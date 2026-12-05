# Лабораторна робота №6 · Електронна бібліотека

[Звіт](docs/report.md) · [Вивід перевірок](docs/evidence)

Потрібні MongoDB Community Server 8.0, MongoDB Compass, `mongosh` та MongoDB Database Tools. Робоча база `library` підключається за адресою `mongodb://127.0.0.1:27017`.

## Виконання

Запусти PowerShell у цій папці. Для вимірювання до індексації використовуй чисту навчальну базу `library`. Скрипти виконуються послідовно.

```powershell
$mongosh = Join-Path $env:LOCALAPPDATA 'Programs\mongosh\mongosh.exe'
& $mongosh 'mongodb://127.0.0.1:27017/library' --norc --file scripts/01-level1.js
& $mongosh 'mongodb://127.0.0.1:27017/library' --norc --file scripts/02-level2.js
& $mongosh 'mongodb://127.0.0.1:27017/library' --norc --file scripts/03-level3.js
.\scripts\04-backup.ps1
.\scripts\05-replica.ps1
```

Підключення у Compass використовує ту саму адресу. Скрипт реплікації запускає три навчальні вузли на портах 27161–27163, перевіряє запис і читання та зупиняє вузли. Основний сервер на порту 27017 працює окремо. Архіви та службові дані локальних вузлів виключено з Git.
