# LeadRescue

[![Tests](https://github.com/Aydenxvi/leadrescue/actions/workflows/tests.yml/badge.svg)](https://github.com/Aydenxvi/leadrescue/actions)

A shared inbox for a small support team. You can see who is waiting, how long they have waited and who is handling the conversation. An internal note leaves the reply timer running.

![Conversation list, message thread and contact details](screenshots/v011-inbox.png)

## Что попробовать

В демо открой **Inbox** и выбери беседу с пометкой **Overdue**. Оставь внутреннюю заметку и посмотри на время ожидания. Оно продолжит идти. Теперь отправь тестовый ответ клиенту и проверь, как изменился статус.

Заметка помогает коллеге разобраться в ситуации, но клиент её не видит. Поэтому в расчёте времени ответа эти два действия разделены. В демо используются вымышленные контакты, сообщения за пределы приложения не уходят.

<details>
<summary>Как выглядит управление сменой на телефоне</summary>

<img src="screenshots/v011-mobile-team.png" width="320" alt="Доступность сотрудников на телефоне">
</details>

## Запуск

Нужен Python 3.12. На Windows можно открыть `START_WINDOWS.bat`. При первом запуске он создаст виртуальное окружение и установит зависимости.

Для ручного запуска активируй виртуальное окружение и выполни в корне проекта

```sh
python -m pip install -r requirements.txt
python scripts/run_local.py
```

Выбери **Explore the interactive demo**. Обычно сервер открывается на [127.0.0.1:8000](http://127.0.0.1:8000/). Если порт занят, адрес появится в терминале. Для демо достаточно SQLite. Настройка Telegram и Docker необязательна.

Для обновления с версии 010 останови сервер и сделай резервную копию `leadrescue.db` и `.env`. Перенеси оба файла в новую папку. База использует ту же схему версии 6. Не добавляй локальные данные в Git.

## Как устроен проект

- [FastAPI и SQLAlchemy](app/main.py) обслуживают карточки клиентов, общий Inbox, воронку продаж и напоминания.
- [Расчёт сроков](app/sla.py) учитывает рабочее расписание и часовой пояс организации.
- [Распределение](app/assignment.py) проверяет доступность сотрудников перед записью назначений.
- [Уведомления](app/notification_engine.py) создаются и из API, и из фоновой задачи. Уникальный ключ в базе защищает от двух уведомлений об одном событии.

## Проверки

В отдельном окружении без рабочих данных выполни

```sh
python -m pip install pytest httpx
python -m pytest -q tests
python scripts/build_frontend.py --check
```

После правок исходных JS или CSS выполни `python scripts/build_frontend.py`. Сборка объединяет файлы в определённом порядке. Сейчас несколько модулей переопределяют одни и те же функции. Следующий шаг — разделить их по экранам.

Это учебная версия. Доставку через реальный Telegram-бот и работу нескольких экземпляров сервера с PostgreSQL нужно проверять отдельно. [Подробности](ARCHITECTURE.md) · [Задачи](NEXT_STEPS.md)
