# Connector credentials

The admin account form is built from the connector's fields. Paste the values below into that form. The gateway does not run OAuth, and it does not ask for a host: each connector already has fixed servers and ports.

The model never receives an account secret. A failed check shows `Connection check failed` and does not repeat the secret.

| Connector | Form fields | Servers |
| --- | --- | --- |
| [Gmail](gmail.md) | Address, App password | `imap.gmail.com:993`, `smtp.gmail.com:465` |
| [Mail.ru](mail-ru.md) | Address, App password | `imap.mail.ru:993`, `smtp.mail.ru:465` |
| [Trello](trello.md) | API key, Token | `api.trello.com:443` |
