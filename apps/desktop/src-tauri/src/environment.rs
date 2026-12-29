use std::{
    collections::HashSet,
    env,
    ffi::{OsStr, OsString},
    os::windows::ffi::OsStringExt,
    ptr,
};

use windows_sys::Win32::{
    Foundation::CloseHandle,
    Security::{TOKEN_DUPLICATE, TOKEN_QUERY},
    System::{
        Environment::{CreateEnvironmentBlock, DestroyEnvironmentBlock},
        Threading::{GetCurrentProcess, OpenProcessToken},
    },
};

/// Windows Installer can omit the user PATH. Import only its missing directories.
pub fn restore_relaunch_path() {
    let Some(login_path) = read_login_path() else {
        return;
    };
    let inherited = env::var_os("PATH").unwrap_or_default();
    if let Some(path) = extend_path(&inherited, &login_path) {
        env::set_var("PATH", path);
    }
}

fn extend_path(inherited: &OsStr, login_path: &OsStr) -> Option<OsString> {
    let mut seen: HashSet<_> = env::split_paths(inherited)
        .map(|path| path.as_os_str().to_ascii_lowercase())
        .collect();
    let mut missing = env::split_paths(login_path)
        .filter(|path| path.is_absolute() && seen.insert(path.as_os_str().to_ascii_lowercase()))
        .peekable();
    missing.peek()?;

    let mut path = inherited.to_os_string();
    if !path.is_empty() && !inherited.as_encoded_bytes().ends_with(b";") {
        path.push(";");
    }
    path.push(env::join_paths(missing).ok()?);
    Some(path)
}

fn read_login_path() -> Option<OsString> {
    // SAFETY: The token is closed after the call. A successful call owns a
    // double-NUL terminated UTF-16 block until DestroyEnvironmentBlock.
    unsafe {
        let mut token = ptr::null_mut();
        if OpenProcessToken(
            GetCurrentProcess(),
            TOKEN_QUERY | TOKEN_DUPLICATE,
            &mut token,
        ) == 0
        {
            return None;
        }
        let mut block = ptr::null_mut();
        let created = CreateEnvironmentBlock(&mut block, token, 0) != 0;
        CloseHandle(token);
        if !created {
            return None;
        }

        let mut cursor: *const u16 = block.cast();
        let path = loop {
            let length = (0..).take_while(|&i| *cursor.add(i) != 0).count();
            if length == 0 {
                break None;
            }
            let entry = std::slice::from_raw_parts(cursor, length);
            if let Some((name, value)) = entry.split_at_checked(5) {
                if name.iter().zip(b"PATH=").all(|(&unit, ascii)| {
                    u8::try_from(unit).is_ok_and(|byte| byte.eq_ignore_ascii_case(ascii))
                }) {
                    break Some(OsString::from_wide(value));
                }
            }
            cursor = cursor.add(length + 1);
        };
        DestroyEnvironmentBlock(block);
        path
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn appends_only_missing_absolute_login_directories() {
        let inherited = OsStr::new(r#""C:\custom;tools";C:\Windows"#);
        let login = OsStr::new(r"c:\windows;relative;C:\user\npm;C:\node;C:\USER\npm");

        assert_eq!(
            extend_path(inherited, login),
            Some(OsString::from(
                r#""C:\custom;tools";C:\Windows;C:\user\npm;C:\node"#
            ))
        );
    }

    #[test]
    fn leaves_inherited_path_alone_when_nothing_is_missing() {
        assert_eq!(
            extend_path(OsStr::new(r"C:\Windows;C:\npm;"), OsStr::new(r"C:\npm")),
            None
        );
    }

    #[test]
    fn avoids_doubling_a_trailing_semicolon() {
        assert_eq!(
            extend_path(OsStr::new(r"C:\Windows;"), OsStr::new(r"C:\user\npm")),
            Some(OsString::from(r"C:\Windows;C:\user\npm"))
        );
    }
}
