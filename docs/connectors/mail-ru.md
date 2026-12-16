# Mail.ru credentials

Paste these into the Mail.ru account form. The same steps apply to `@mail.ru`, `@bk.ru`, `@inbox.ru`, and `@list.ru` mailboxes.

| Field | Value |
| --- | --- |
| Address | The full mailbox address |
| App password | A Mail password for an external application, not the password you use on the website |

The connector is allowed to connect only to these servers. You do not enter them in the form.

| Role | Server | Port | Encryption |
| --- | --- | --- | --- |
| IMAP | `imap.mail.ru` | 993 | TLS |
| SMTP | `smtp.mail.ru` | 465 | TLS |

Saving the account logs in over IMAP. The check does not send mail and does not use POP. A password limited to sending mail cannot pass that IMAP login, so create the password with full access to Mail.

## Create the password

Mail requires a phone number on the account before it will issue this password. The password is shown once.

1. Open the mailbox on the web.
2. Go to Settings, then All settings, then Security, then Passwords for external applications.
3. Create a password. Name it so you can delete it later, for example `MCP Gateway`.
4. When Mail asks for the protocol, choose full access to Mail (`Полный доступ к Почте`).
5. Copy the password Mail shows.
6. In the gateway admin UI, open Connectors, choose Mail.ru, and add an account. Put the mailbox in **Address** and this password in **App password**.

Official reference: [How to sign in to Mail from another mail program](https://help.mail.ru/mail/login/mailer/).
