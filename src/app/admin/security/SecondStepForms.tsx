"use client";

import { useActionState } from "react";

import { startSecondStepAction, turnOffSecondStepAction, turnOnSecondStepAction, type StartState } from "./actions";

const field = "mt-1.5 w-full max-w-sm rounded-xl border-2 px-4 py-3 text-base";

function Problem({ id, children }: { id: string; children?: string }) {
  return children ? <p id={id} role="alert" className="ops-inset mt-3 px-4 py-3 text-sm font-semibold leading-relaxed">{children}</p> : null;
}

function Password({ id }: { id: string }) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-bold">Your password</label>
      <input id={id} name="password" type="password" autoComplete="current-password" required className={field} />
    </div>
  );
}

function Code({ id }: { id: string }) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-bold">Six-digit code from the app</label>
      <input id={id} name="code" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={9} required className={field} />
    </div>
  );
}

export function TurnOn() {
  const [state, start, starting] = useActionState<StartState, FormData>(startSecondStepAction, {});
  if (state.started) return <Confirm started={state.started} />;
  return (
    <form action={start}>
      <Password id="start-password" />
      <Problem id="start-problem">{state.error}</Problem>
      <button type="submit" disabled={starting} className="ops-button mt-4" data-variant="primary">
        {starting ? "Checking…" : "Set up"}
      </button>
    </form>
  );
}

function Confirm({ started }: { started: NonNullable<StartState["started"]> }) {
  const [state, confirm, confirming] = useActionState(turnOnSecondStepAction, {});
  return (
    <form action={confirm}>
      <ol className="grid gap-5 text-sm leading-relaxed">
        <li>
          <p className="font-bold">1. Add this account to your authenticator app</p>
          {started.qr && (
            // Black on white whatever the theme: a camera needs the contrast and the border.
            <svg viewBox={`0 0 ${started.qr.size} ${started.qr.size}`} role="img" aria-label="Code to scan with your authenticator app" shapeRendering="crispEdges" className="mt-3 h-auto w-full max-w-60 rounded-lg">
              <rect width="100%" height="100%" fill="#fff" />
              <path d={started.qr.path} fill="#000" />
            </svg>
          )}
          <p className="mt-3">{started.qr ? "Or type this key into the app:" : "Type this key into the app:"}</p>
          <p className="ops-inset mt-1 max-w-sm px-4 py-3 font-mono text-base font-bold [overflow-wrap:anywhere]" data-testid="second-step-key">{started.key}</p>
          <p className="mt-2">
            <a href={started.uri} className="ops-link inline-flex min-h-11 items-center">Open in an app on this device</a>
          </p>
          <p className="ops-muted">Do not photograph, email or save the key. It is not shown again.</p>
        </li>
        <li>
          <p className="font-bold">2. Type the code the app shows</p>
          <div className="mt-2"><Code id="confirm-code" /></div>
        </li>
      </ol>
      <input type="hidden" name="setup" value={started.setup} />
      <Problem id="confirm-problem">{state.error}</Problem>
      <p className="ops-muted mt-3 text-sm leading-relaxed">You will be signed out everywhere, then sign in again with the next code.</p>
      <button type="submit" disabled={confirming} className="ops-button mt-4" data-variant="primary">
        {confirming ? "Checking…" : "Turn on"}
      </button>
    </form>
  );
}

export function TurnOff() {
  const [state, turnOff, turningOff] = useActionState(turnOffSecondStepAction, {});
  return (
    <form action={turnOff} className="grid gap-4">
      <Password id="off-password" />
      <Code id="off-code" />
      <Problem id="off-problem">{state.error}</Problem>
      <div>
        <button type="submit" disabled={turningOff} className="ops-button">{turningOff ? "Checking…" : "Turn off"}</button>
      </div>
    </form>
  );
}
