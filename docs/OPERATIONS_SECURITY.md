# Office sign-in security

## The second step

An office account can ask for a code from an authenticator app as well as the password. It is off until you turn it on:
**Office, Sign-in security**. You need your password and the phone. Turning it on signs you out everywhere, and you
sign in again with the next code.

Each code works once. After ten codes in 15 minutes, wait 15 minutes.

## Lost phone

There is no way round this on the website, on purpose. Somebody with access to the database does it from a terminal, in
the project folder:

```bash
npm run admin:reset-second-step -- "name@example.com"
```

For the pilot database, put `BSCJ_PILOT=1` in front, as with `admin:create` (`PILOT_RUNBOOK.md`).

1. Read the **Target** line. If it is not the database you mean, stop.
2. Type the account's address again to confirm.
3. Sign in with the password alone. If anybody else may know it, use **Forgotten your password?** first.
4. Set the second step up again on the new phone.

It removes the second step from that one account, signs it out everywhere and leaves a line in the audit log. It does not
change the password.

## "The second step cannot be checked"

The secret is locked with `ACCESS_SECRET_KEY`, or with `AUTH_SECRET` when that is not set. If the one in use changes,
**including adding `ACCESS_SECRET_KEY` for the first time**, the account cannot sign in and the lost-phone command is the
way back. So: turn the second step off, change the key, turn it on again. The same change also makes stored key-safe
codes unreadable.
