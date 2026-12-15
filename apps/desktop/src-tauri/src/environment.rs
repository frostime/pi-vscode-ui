//! Restore the user environment that launchers such as Windows Installer leave
//! out when they relaunch FrostPi after an update.
//!
//! The MSI `LaunchApplication` custom action starts the new process with only
//! the machine environment. Inherited values stay authoritative; the registry
//! only fills in variables the current process is missing.

use std::collections::HashSet;

/// Add missing machine and user environment variables to the current process.
pub fn repair_inherited_environment() {
    #[cfg(windows)]
    {
        let inherited_names = inherited_environment_names();
        let inherited_path = std::env::var_os("PATH")
            .map(|value| value.to_string_lossy().into_owned())
            .unwrap_or_default();
        let machine = read_environment_key(
            windows_sys::Win32::System::Registry::HKEY_LOCAL_MACHINE,
            MACHINE_ENVIRONMENT_KEY,
        );
        let user = read_environment_key(
            windows_sys::Win32::System::Registry::HKEY_CURRENT_USER,
            USER_ENVIRONMENT_KEY,
        );
        for (name, value) in merged_environment(&inherited_names, &inherited_path, &machine, &user)
        {
            std::env::set_var(name, value);
        }
    }
}

#[cfg(windows)]
const MACHINE_ENVIRONMENT_KEY: &str =
    "SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment";
#[cfg(windows)]
const USER_ENVIRONMENT_KEY: &str = "Environment";

fn inherited_environment_names() -> HashSet<String> {
    std::env::vars_os()
        .map(|(name, _)| name.to_string_lossy().to_ascii_lowercase())
        .collect()
}

/// Return the variables to add or extend, preferring inherited, then machine,
/// then user values.
fn merged_environment(
    inherited_names: &HashSet<String>,
    inherited_path: &str,
    machine: &[(String, String)],
    user: &[(String, String)],
) -> Vec<(String, String)> {
    let mut updates = Vec::new();
    let machine_path = lookup_value(machine, "path").unwrap_or("");
    let user_path = lookup_value(user, "path").unwrap_or("");
    let merged_path = merge_path(inherited_path, &[machine_path, user_path]);
    if merged_path != inherited_path {
        updates.push(("PATH".to_string(), merged_path));
    }
    let mut seen = inherited_names.clone();
    for (name, value) in machine.iter().chain(user.iter()) {
        if name.eq_ignore_ascii_case("path") {
            continue;
        }
        if seen.insert(name.to_ascii_lowercase()) {
            updates.push((name.clone(), value.clone()));
        }
    }
    updates
}

fn lookup_value<'a>(entries: &'a [(String, String)], name: &str) -> Option<&'a str> {
    entries
        .iter()
        .find(|(key, _)| key.eq_ignore_ascii_case(name))
        .map(|(_, value)| value.as_str())
}

/// Keep inherited order and append registry entries that are not present yet.
fn merge_path(inherited: &str, extra_sources: &[&str]) -> String {
    let mut seen: HashSet<String> = path_entries(inherited).map(path_key).collect();
    let mut appended: Vec<&str> = Vec::new();
    for source in extra_sources {
        for entry in path_entries(source) {
            if seen.insert(path_key(entry)) {
                appended.push(entry);
            }
        }
    }
    if appended.is_empty() {
        return inherited.to_string();
    }
    let base = inherited.trim_end_matches(';');
    if base.is_empty() {
        appended.join(";")
    } else {
        format!("{base};{}", appended.join(";"))
    }
}

fn path_entries(value: &str) -> impl Iterator<Item = &str> {
    value
        .split(';')
        .map(str::trim)
        .filter(|entry| !entry.is_empty())
}

fn path_key(entry: &str) -> String {
    entry.trim_end_matches(['\\', '/']).to_lowercase()
}

#[cfg(windows)]
fn read_environment_key(
    root: windows_sys::Win32::System::Registry::HKEY,
    subkey: &str,
) -> Vec<(String, String)> {
    use windows_sys::Win32::Foundation::{ERROR_NO_MORE_ITEMS, ERROR_SUCCESS};
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegEnumValueW, RegOpenKeyExW, HKEY, KEY_READ, REG_EXPAND_SZ, REG_SZ,
    };

    let subkey_wide: Vec<u16> = subkey.encode_utf16().chain(std::iter::once(0)).collect();
    let mut key: HKEY = std::ptr::null_mut();
    if unsafe { RegOpenKeyExW(root, subkey_wide.as_ptr(), 0, KEY_READ, &mut key) } != ERROR_SUCCESS
    {
        return Vec::new();
    }
    let mut entries = Vec::new();
    let mut index = 0u32;
    loop {
        let mut name = vec![0u16; 1024];
        let mut name_len = name.len() as u32;
        let mut data = vec![0u8; 64 * 1024];
        let mut data_len = data.len() as u32;
        let mut value_type = 0u32;
        let status = unsafe {
            RegEnumValueW(
                key,
                index,
                name.as_mut_ptr(),
                &mut name_len,
                std::ptr::null(),
                &mut value_type,
                data.as_mut_ptr(),
                &mut data_len,
            )
        };
        if status == ERROR_NO_MORE_ITEMS {
            break;
        }
        index += 1;
        if status != ERROR_SUCCESS || (value_type != REG_SZ && value_type != REG_EXPAND_SZ) {
            continue;
        }
        let Some(name) = utf16_string(&name[..name_len as usize]) else {
            continue;
        };
        let Some(mut value) = utf16_bytes_string(&data[..data_len as usize]) else {
            continue;
        };
        if name.is_empty() {
            continue;
        }
        if value_type == REG_EXPAND_SZ {
            value = expand_environment_variables(&value);
        }
        entries.push((name, value));
    }
    unsafe { RegCloseKey(key) };
    entries
}

#[cfg(windows)]
fn utf16_string(units: &[u16]) -> Option<String> {
    Some(String::from_utf16_lossy(units))
}

#[cfg(windows)]
fn utf16_bytes_string(bytes: &[u8]) -> Option<String> {
    let units: Vec<u16> = bytes
        .chunks_exact(2)
        .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
        .collect();
    let end = units
        .iter()
        .rposition(|unit| *unit != 0)
        .map_or(0, |index| index + 1);
    utf16_string(&units[..end])
}

#[cfg(windows)]
fn expand_environment_variables(value: &str) -> String {
    use windows_sys::Win32::System::Environment::ExpandEnvironmentStringsW;

    if !value.contains('%') {
        return value.to_string();
    }
    let source: Vec<u16> = value.encode_utf16().chain(std::iter::once(0)).collect();
    unsafe {
        let needed = ExpandEnvironmentStringsW(source.as_ptr(), std::ptr::null_mut(), 0);
        if needed == 0 {
            return value.to_string();
        }
        let mut expanded = vec![0u16; needed as usize];
        let written = ExpandEnvironmentStringsW(source.as_ptr(), expanded.as_mut_ptr(), needed);
        if written == 0 || written > needed {
            return value.to_string();
        }
        expanded.truncate(written.saturating_sub(1) as usize);
        String::from_utf16_lossy(&expanded)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(items: &[&str]) -> HashSet<String> {
        items.iter().map(|item| item.to_ascii_lowercase()).collect()
    }

    #[test]
    fn appends_missing_user_path_entries_after_the_inherited_path() {
        let machine = vec![("Path".to_string(), "C:\\Windows;C:\\Tools".to_string())];
        let user = vec![(
            "Path".to_string(),
            "C:\\Tools;C:\\Users\\me\\npm".to_string(),
        )];

        let updates =
            merged_environment(&names(&["path"]), "C:\\Windows;C:\\Tools", &machine, &user);

        assert_eq!(
            updates,
            vec![(
                "PATH".to_string(),
                "C:\\Windows;C:\\Tools;C:\\Users\\me\\npm".to_string()
            )]
        );
    }

    #[test]
    fn leaves_the_inherited_path_untouched_when_registry_entries_exist() {
        let path = "C:\\Windows;C:\\Tools;c:\\users\\me\\npm;";
        let machine = vec![("Path".to_string(), "C:\\Windows;C:\\Tools".to_string())];
        let user = vec![("Path".to_string(), "C:\\Users\\me\\npm".to_string())];

        let updates = merged_environment(&names(&["path"]), path, &machine, &user);

        assert!(updates.is_empty());
    }

    #[test]
    fn deduplicates_path_entries_case_insensitively_and_ignores_trailing_separators() {
        assert_eq!(
            merge_path(
                "C:\\Windows;C:\\Tools\\",
                &["c:\\windows", "C:\\TOOLS", "C:\\Users\\me\\npm\\"]
            ),
            "C:\\Windows;C:\\Tools\\;C:\\Users\\me\\npm\\"
        );
    }

    #[test]
    fn fills_missing_variables_in_machine_then_user_order_without_overwriting() {
        let machine = vec![
            ("JAVA_HOME".to_string(), "C:\\Java".to_string()),
            ("Shared".to_string(), "machine".to_string()),
        ];
        let user = vec![
            ("Shared".to_string(), "user".to_string()),
            ("PNPM_HOME".to_string(), "C:\\pnpm".to_string()),
            ("TEMP".to_string(), "C:\\ignored".to_string()),
        ];

        let updates =
            merged_environment(&names(&["path", "java_home", "temp"]), "", &machine, &user);

        assert_eq!(
            updates,
            vec![
                ("Shared".to_string(), "machine".to_string()),
                ("PNPM_HOME".to_string(), "C:\\pnpm".to_string()),
            ]
        );
    }

    #[test]
    fn builds_a_path_when_the_inherited_path_is_missing() {
        assert_eq!(
            merge_path("", &["C:\\Windows", "C:\\Users\\me\\npm"]),
            "C:\\Windows;C:\\Users\\me\\npm"
        );
    }

    #[test]
    #[cfg(windows)]
    fn reads_the_machine_environment_from_the_registry() {
        use windows_sys::Win32::System::Registry::HKEY_LOCAL_MACHINE;

        let machine = read_environment_key(HKEY_LOCAL_MACHINE, MACHINE_ENVIRONMENT_KEY);

        assert!(lookup_value(&machine, "path").is_some_and(|path| !path.is_empty()));
        assert!(machine.len() > 1);
    }

    #[test]
    #[cfg(windows)]
    fn restores_user_path_entries_missing_from_a_machine_only_environment() {
        use windows_sys::Win32::System::Registry::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};

        let machine = read_environment_key(HKEY_LOCAL_MACHINE, MACHINE_ENVIRONMENT_KEY);
        let user = read_environment_key(HKEY_CURRENT_USER, USER_ENVIRONMENT_KEY);
        let machine_path = lookup_value(&machine, "path").unwrap_or("");
        let user_entries: Vec<&str> = lookup_value(&user, "path")
            .unwrap_or("")
            .split(';')
            .map(str::trim)
            .filter(|entry| !entry.is_empty())
            .collect();
        let seen: HashSet<String> = path_entries(machine_path).map(path_key).collect();
        let Some(missing) = user_entries
            .iter()
            .find(|entry| !seen.contains(&path_key(entry)))
        else {
            return;
        };

        let updates = merged_environment(&names(&["path"]), machine_path, &machine, &user);

        let merged = updates
            .iter()
            .find(|(name, _)| name == "PATH")
            .map(|(_, value)| value.as_str())
            .expect("missing user PATH entries must extend the machine PATH");
        assert!(merged.starts_with(machine_path));
        assert!(path_entries(merged).any(|entry| path_key(entry) == path_key(missing)));
    }
}
