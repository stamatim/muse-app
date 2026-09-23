export const EXIT = {
  ok: 0,
  fail: 1,
  usage: 2,
  notMacos: 3,
  windows: 4,
  missing: 5,
} as const

export class PackageError extends Error {
  readonly exitCode: number

  constructor(message: string, exitCode: number) {
    super(message)
    this.name = "PackageError"
    this.exitCode = exitCode
  }
}
