import { Dialog } from "@base-ui/react/dialog"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { useState } from "react"
import type { BeatportStatus } from "@muse/contract"

import { beatportAtom, signInAtom, signOutAtom } from "./client.ts"
import { Button, inputClass } from "./ui.tsx"
import { beatportProblem, errorText } from "./words.ts"

/** Null until the domain has said. */
export const useBeatport = (): BeatportStatus | null => {
  const status = useAtomValue(beatportAtom)
  return AsyncResult.isSuccess(status) ? status.value : null
}

/** The account at the foot of the sidebar. */
export const BeatportAccount = ({ onSignIn, onSignOut }: { onSignIn: () => void; onSignOut: () => void }) => {
  const status = useBeatport()
  if (!status) return null
  const problem = beatportProblem(status)
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-caption text-fg-secondary" title={status.username ?? undefined}>
          Beatport
        </span>
        {status.state === "signed in" ? (
          <Button variant="ghost" size="sm" onClick={onSignOut} aria-label="Sign out of Beatport">
            Sign out
          </Button>
        ) : (
          <Button variant="ghost" size="sm" onClick={onSignIn} aria-label="Sign in to Beatport">
            Sign in
          </Button>
        )}
      </div>
      <p role="status" className="text-caption text-warning-fg">
        {problem}
      </p>
    </>
  )
}

export const useSignOut = (onProblem: (text: string) => void) => {
  const signOut = useAtomSet(signOutAtom, { mode: "promiseExit" })
  return async () => {
    const exit = await signOut({ payload: undefined })
    if (Exit.isFailure(exit)) onProblem(errorText(Cause.squash(exit.cause)))
  }
}

export const SignInDialog = ({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) => (
  <Dialog.Root open={open} onOpenChange={onOpenChange}>
    <Dialog.Portal>
      <Dialog.Backdrop className="fixed inset-0 z-(--z-overlay) bg-(--overlay)" />
      <Dialog.Viewport className="fixed inset-0 z-(--z-modal) flex items-start justify-center px-4 pt-[18vh] pb-4">
        <Dialog.Popup className="flex w-full max-w-[380px] flex-col gap-4 rounded-2xl bg-modal p-6 shadow-lg">
          <Dialog.Title className="text-heading-lg">Sign in to Beatport</Dialog.Title>
          <Dialog.Description className="text-body-sm text-fg-secondary">
            Muse looks your tracks up with your own account. It keeps the sign-in in the Keychain, and never your
            password.
          </Dialog.Description>
          <SignInForm onDone={() => onOpenChange(false)} />
        </Dialog.Popup>
      </Dialog.Viewport>
    </Dialog.Portal>
  </Dialog.Root>
)

const SignInForm = ({ onDone }: { onDone: () => void }) => {
  const signIn = useAtomSet(signInAtom, { mode: "promiseExit" })
  const known = useBeatport()?.username ?? ""
  const [username, setUsername] = useState(known)
  const [password, setPassword] = useState("")
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  const submit = async () => {
    if (busy || !username.trim() || !password) return
    setBusy(true)
    setProblem(null)
    const exit = await signIn({ payload: { username, password } })
    setBusy(false)
    if (Exit.isSuccess(exit)) return onDone()
    setProblem(errorText(Cause.squash(exit.cause)))
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
      className="flex flex-col gap-3 text-body-sm"
    >
      <label className="flex flex-col gap-1">
        <span className="text-fg-secondary">Username or email</span>
        <input
          name="username"
          autoComplete="username"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          autoFocus={!known}
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          className={inputClass}
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-fg-secondary">Password</span>
        <input
          name="password"
          type="password"
          autoComplete="current-password"
          autoFocus={Boolean(known)}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className={inputClass}
        />
      </label>
      <p role="alert" className="min-h-[22px] text-danger-fg">
        {problem}
      </p>
      <div className="flex justify-end gap-2">
        <Dialog.Close render={<Button disabled={busy} />}>Cancel</Dialog.Close>
        <Button type="submit" variant="primary" disabled={busy || !username.trim() || !password}>
          {busy ? "Signing in…" : "Sign in"}
        </Button>
      </div>
    </form>
  )
}
