export class PiRpcProtocolError extends Error {
  override readonly name = "PiRpcProtocolError";
}

export class PiRpcCommandError extends Error {
  override readonly name = "PiRpcCommandError";

  constructor(
    message: string,
    readonly command: string,
    /** A timeout does not establish whether Pi applied the command. */
    readonly reason: "rejected" | "timeout" = "rejected",
  ) {
    super(message);
  }
}

export class PiRpcProcessError extends Error {
  override readonly name = "PiRpcProcessError";
}
