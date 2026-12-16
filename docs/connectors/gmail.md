# Gmail credentials

Paste these into the Gmail account form:

| Field | Value |
| --- | --- |
| Address | The full mailbox address, for example `name@gmail.com` |
| App password | A Google app password, not the Google account password |

The connector talks only to these servers. You do not enter them in the form.

| Role | Server | Port | Encryption |
| --- | --- | --- | --- |
| IMAP | `imap.gmail.com` | 993 | TLS |
| SMTP | `smtp.gmail.com` | 465 | TLS |

Saving the account logs in on both servers. The check fails if either login fails. The connector does not use POP.

## Create an app password

Google rejects the normal account password on IMAP and SMTP. An app password exists only after 2-Step Verification is on. Google shows the password once.

1. Turn on [2-Step Verification](https://myaccount.google.com/signinoptions/two-step-verification) for the Google account that owns the mailbox.
2. Open [App passwords](https://myaccount.google.com/apppasswords). If the page is missing, the account has no app-password option: 2-Step Verification is off, the account is in Advanced Protection, or a Workspace administrator has disabled app passwords.
3. Name the password so you can revoke it later, for example `MCP Gateway`, and create it.
4. Copy the 16-character password. Spaces in Google's display do not matter.
5. In the gateway admin UI, open Connectors, choose Gmail, and add an account. Put the mailbox in **Address** and the app password in **App password**.

Use the same app password for IMAP and SMTP. Changing the Google account password revokes existing app passwords; create a new one and update the account.

Official references: [Sign in with app passwords](https://support.google.com/mail/answer/185833) and [IMAP and SMTP addresses](https://developers.google.com/workspace/gmail/imap/imap-smtp).
