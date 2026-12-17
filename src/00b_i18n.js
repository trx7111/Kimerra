(function () {
  "use strict";

  const NS = (window.Kimerra = window.TeleCord = window.YanTrixcord = window.Kimerra || window.TeleCord || {});

  const DICT_EN = {
    "Настройки": "Settings",
    "Настройки Kimerra": "Kimerra Settings",
    "Классический вид Яндекс Телемоста": "Classic Yandex Telemost View",
    "Создать или войти в канал": "Create or Join Channel",
    "Мой аккаунт и статус": "My Account & Status",
    "Мой аккаунт": "My Account",
    "Пользователь": "User",
    "Приложение": "Application",
    "Голос и видео": "Voice & Video",
    "HD-стрим": "HD Stream",
    "Горячие клавиши": "Hotkeys",
    "Игровой оверлей": "Game Overlay",
    "Внешний вид": "Appearance",
    "Внешний вид и макет": "Appearance & Layout",
    "Звуки и уведомления": "Sounds & Notifications",
    "Система": "System",
    "Система и производительность": "System & Performance",
    "Обновления": "Updates",
    "Обновления Kimerra": "Kimerra Updates",
    "О Kimerra": "About Kimerra",
    "Главная": "Home",
    "Личные чаты": "Direct Messages",
    "Друзья": "Friends",
    "В сети": "Online",
    "Отошёл": "Idle",
    "Не беспокоить": "Do Not Disturb",
    "Не в сети": "Offline",
    "Все": "All",
    "Все контакты": "All Contacts",
    "Добавить друга": "Add Friend",
    "Добавить друга или найти контакт": "Add Friend or Search Contact",
    "Найти": "Search",
    "Чат": "Chat",
    "Пригласить": "Invite",
    "Пригласить друзей": "Invite Friends",
    "В центре": "Embedded",
    "Весь экран": "Fullscreen",
    "Окно": "Popout",
    "Выйти из полного экрана": "Exit Fullscreen",
    "Выйти из полного экрана (Esc)": "Exit Fullscreen (Esc)",
    "Вернуться в Kimerra": "Return to Kimerra",
    "Закрыть настройки (Esc)": "Close Settings (Esc)",
    "Комната свободна": "Room is empty",
    "Войти в комнату": "Join Room",
    "Смотреть стрим": "Watch Stream",
    "Создать / Войти": "Create / Join",
    "Создать комнату": "Create Room",
    "Создать канал": "Create Channel",
    "Вступить в канал": "Join Channel",
    "Сохранить": "Save",
    "Отмена": "Cancel",
    "Отмена (Esc)": "Cancel (Esc)",
    "Закрыть": "Close",
    "Стоп": "Stop",
    "Остановить": "Stop",
    "Обновить": "Update",
    "Обновляю...": "Updating...",
    "Скрыть": "Hide",
    "Проверить": "Test",
    "Прослушать": "Preview",
    "Микрофон": "Microphone",
    "Камера": "Camera",
    "Стрим": "Stream",
    "В эфире": "Live",
    "В окне": "Docked",
    "Поверх": "Float",
    "Без микро": "Mic Muted",
    "Звук выкл.": "Deafened",
    "Серверный мьют": "Server Muted",
    "Стрим экрана": "Screen Share",
    "Стрим (Демонстрация экрана)": "Stream (Screen Share)",
    "Отключить звук (Deafen)": "Deafen",
    "Голосовая связь": "Voice Connected",
    "Без эффекта": "No Effect",
    "Эффект голоса": "Voice FX",
    "Демонстрация экрана": "Screen Share",
    "Запустить стрим": "Start Stream",
    "Выберите экран или окно": "Choose a Screen or Window",
    "Основной экран будет выбран автоматически": "Primary screen will be selected automatically",
    "Разрешение": "Resolution",
    "Кодек": "Codec",
    "Режим": "Mode",
    "Плавность (Игры)": "Motion (Games)",
    "Чёткость (Текст)": "Sharpness (Text)",
    "Чёткость (Текст/Код)": "Sharpness (Text/Code)",
    "Авто": "Auto",
    "Нативное": "Native",
    "Нативное разрешение экрана": "Native Screen Resolution",
    "Звук (Pro Stereo)": "Audio (Pro Stereo)",
    "Курсор": "Cursor",
    "Громкость стрима": "Stream Volume",
    "Громкость голоса": "User Volume",
    "Заглушён": "Muted",
    "Личное сообщение": "Direct Message",
    "💬 Отправить сообщение": "💬 Send Direct Message",
    "Отправить сообщение": "Send Direct Message",
    "Канал": "Channel",
    "✕ Закрыть вкладку": "✕ Close Tab",
    "Глобальные возможности канала": "Global Channel Features",
    "Верхние вкладки канала": "Top Channel Tabs",
    "🔔 Разрешить типы (Tips)": "🔔 Allow Tips",
    "👉 Разрешить тычки (Poke)": "👉 Allow Pokes",
    "🎙 Разрешить рацию (Whisper)": "🎙 Allow Whisper",
    "🏷 Разрешить роли": "🏷 Allow Roles",
    "🔊 Уведомления канала": "🔊 Channel Notifications",
    "Отключение скрывает пункт «Типнуть» из меню и блокирует сигналы": "Hides Tip from menus and blocks incoming Tips",
    "Всплывающие сообщения и эмодзи поверх экрана": "Floating messages and emoji flashes over screen",
    "Личное голосовое обращение по клавише в комнате": "Push-to-whisper private voice inside a room",
    "Отображение ролей и пункт «Выдать роль» в контекстном меню": "Show role tags and Assign Role in context menu",
    "Звуки входа/выхода из комнаты, запуска стрима и плашки входа": "Room join/leave, stream sounds and join banners",
    "🔕 Отключить звуки канала (у себя)": "🔕 Mute channel sounds (for me)",
    "🔔 Включить звуки канала (у себя)": "🔔 Unmute channel sounds (for me)",
    "Звуки уведомлений по каналам (только у вас)": "Per-Channel Notification Sounds (Personal)",
    "Вы можете отключить звуки входа/выхода, стримов и плашек входа для конкретных каналов": "Mute room join/leave, stream sounds and join banners for specific channels",
    "Отключено глобально администратором канала": "Disabled globally by channel admin",
    "Заглушено для вас": "Muted for you",
    "Звуки и плашки включены": "Sounds and banners enabled",
    "Скопировать ID": "Copy ID",
    "📺 Смотреть трансляцию": "📺 Watch Stream",
    "🔔 Типнуть": "🔔 Tip",
    "🔔 Типнуть (ограничено)": "🔔 Tip (blocked)",
    "👉 Тыкнуть (Poke)": "👉 Poke",
    "Выдать роль": "Assign Role",
    "Изменить ник на канале": "Change Channel Nickname",
    "Изменить аватар на канале": "Change Channel Avatar",
    "Замьютить микрофон (сервер)": "Server Mute Mic",
    "Снять серверный мьют": "Remove Server Mute",
    "Разрешить типы": "Allow Tips",
    "Ограничить типы": "Block Tips",
    "Переместить в комнату": "Move to Room",
    "Выгнать из комнаты": "Kick from Room",
    "Кикнуть с канала": "Kick from Channel",
    "Забанить на канале": "Ban from Channel",
    "Разбанить": "Unban",
    "Забаненные участники": "Banned Members",
    "Назначить клавишу": "Assign Hotkey",
    "Нажмите клавишу...": "Press a key...",
    "Нажмите клавишу / кнопку мыши...": "Press key or mouse button...",
    "Горячие клавиши не назначены": "No hotkey assigned",
    "Изменить гор...": "Edit key...",
    "Установить гор...": "Set key...",
    "Удалить": "Delete",
    "🎙 Whisper (Рация)": "🎙 Whisper (Walkie-Talkie)",
    "Убрать Whisper": "Remove Whisper",
    "📞 Звонок": "📞 Call",
    "🏠 Обзор": "🏠 Overview",
    "Кинотеатр": "Cinema",
    "Кинотеатр Kimerra": "Kimerra Cinema",
    "Диджей": "DJ Deck",
    "Дополнительные вкладки канала": "Channel Activity Tabs",
    "Выберите вкладки, которые появятся в верхней части центрального окна у всех участников канала, и задайте их порядок.": "Choose activity tabs to display at the top of the channel for all members and set their order.",
    "Показывать текущую игру рядом с ником": "Show current game near nickname",
    "Автоопределение запущенной игры включено (сейчас игра не запущена)": "Auto-detection enabled (no game running now)",
    "Автоопределение запущенной игры отключено": "Game auto-detection is disabled",
    "Скрыто — другие участники не видят, во что вы играете": "Hidden — other members cannot see what game you are playing",
    "Язык интерфейса": "Interface Language",
    "Переключает язык всех меню и кнопок Kimerra моментально": "Switches the language of all Kimerra menus and buttons instantly",
    "Русский / English — применяется ко всему интерфейсу моментально": "Russian / English — applies across the entire UI immediately",
    "Тема оформления": "Theme",
    "Тёмная (Discord)": "Dark (Discord)",
    "Акцентный цвет": "Accent Color",
    "Масштаб интерфейса": "Interface Scale",
    "Масштаб интерфейса (": "Interface Scale (",
    "Ширина панели комнат (": "Sidebar Width (",
    "Ширина правого чата (": "Chat Width (",
    "Громкость саундпада (": "Soundpad Volume (",
    "Громкость эффектов (": "Sound Effects Volume (",
    "Прозрачность оверлея (": "Overlay Opacity (",
    "Битрейт видео:": "Video Bitrate:",
    "Резкость картинки (": "Sharpness (",
    "Яркость (": "Brightness (",
    "Контрастность (": "Contrast (",
    "Насыщенность цветов (": "Saturation (",
    "Громкость просмотра стрима (": "Stream Playback Volume (",
    "Мбит/с": "Mbps",
    "Уменьшает или увеличивает элементы и шрифты Kimerra (двойной клик — сброс на 100%)": "Scales Kimerra UI elements and fonts (double-click to reset to 100%)",
    "Тяните границу левой панели мышью или настройте ползунком (190–440 px)": "Drag the left panel border or adjust slider (190–440 px)",
    "Тяните границу чата мышью или настройте ползунком (240–620 px)": "Drag the chat border or adjust slider (240–620 px)",
    "Встраивать окно звонка внутрь Kimerra": "Embed call window inside Kimerra",
    "Если выключено — окно звонка открывается поверх": "When off — call window opens floating above",

    // Voice & Video settings
    "Устройство ввода (Микрофон)": "Input Device (Microphone)",
    "Устройство вывода (Динамики / Наушники)": "Output Device (Speakers / Headphones)",
    "Проверка микрофона": "Microphone Test",
    "По умолчанию": "Default",
    "Профили и эффекты голоса (слышно всем в комнате)": "Voice Profiles & Effects (heard by everyone in room)",
    "Голосовой профиль": "Voice Profile",
    "Стандартный": "Standard",
    "Изоляция голоса": "Voice Isolation",
    "Студия": "Studio",
    "Студийный профиль звука": "Studio Audio Profile",
    "Постоянный звук": "Always On",
    "Эффекты": "Effects",
    "Прослушать свой голос (тест профиля и эффекта)": "Listen to yourself (Voice FX preview)",
    "Выводит обработанный голос вам в наушники для проверки": "Routes processed voice to your headphones for testing",
    "Саундпад (встроенный • слышно в комнате)": "Soundpad (built-in • heard by room)",
    "При запуске автоматически обходит шумодав Телемоста и возвращается к норме после окончания звука": "Automatically bypasses Telemost noise suppression while playing and restores after playback",
    "+ Загрузить MP3 / WAV": "+ Upload MP3 / WAV",
    "Камера не найдена": "No camera found",
    "Проверить камеру": "Test Camera",
    "Выключить превью": "Stop Preview",
    "Входить в комнату с выключенным микрофоном": "Join rooms muted",
    "Полезно для больших каналов": "Useful for large channels",
    "Качество связи и оптимизация стрима": "Connection Quality & Stream Optimization",
    "Высокий приоритет процесса и таймер 1 мс": "High process priority & 1 ms timer",
    "Стабилизирует FPS и снижает лаги звука/стрима в играх": "Stabilizes FPS and reduces audio/stream jitter in games",
    "Параметры трансляции Telemost:": "Telemost stream settings:",
    "GPU-растеризация и Zero-Copy WebEngine включены.": "GPU rasterization and Zero-Copy WebEngine enabled.",
    "Нативный стрим в Яндекс Телемосте ограничен сервером Goloom (VP8, до 2 Мбит/с, 30 FPS — лимит SFU Яндекса).": "Native Yandex Telemost stream is capped by Goloom server (VP8, up to 2 Mbps, 30 FPS — Yandex SFU limit).",

    // Hotkeys
    "Пользовательские горячие клавиши": "Custom Hotkeys",
    "Глобальные сочетания клавиш и кнопок мыши (включая Mouse 4/5 и отдельные клавиши вроде «=»), работают в любых играх и программах.": "Global keyboard & mouse bindings (including Mouse 4/5 and single keys like '='), work in all games and apps.",
    "Добавить горячие клавиши": "Add Hotkey",
    "Когда открыта эта страница, горячие клавиши отключены.": "Hotkeys are paused while this page is open.",
    "Нет назначенных клавиш. Нажмите «+ Добавить горячие клавиши».": "No hotkeys assigned. Click \"+ Add Hotkey\".",
    "Действие горячих клавиш": "Hotkey Action",
    "Вкл./выкл. микрофон": "Toggle Microphone",
    "Включает или выключает ваш микрофон.": "Mutes or unmutes your microphone.",
    "Рация (Push-to-Talk)": "Push-to-Talk",
    "Держите клавишу зажатой, чтобы говорить в комнате.": "Hold key to speak in the voice room.",
    "Заглушить на удержание (Push-to-Mute)": "Push-to-Mute",
    "Временно выключает микрофон при удержании клавиши.": "Temporarily mutes mic while holding the key.",
    "Вкл./выкл. звук (Deafen)": "Toggle Deafen",
    "Отключает или включает весь входящий звук Телемоста.": "Mutes or unmutes all incoming Telemost audio.",
    "Вкл./выкл. камеру": "Toggle Camera",
    "Переключает трансляцию вашей веб-камеры.": "Toggles your webcam stream.",
    "Начать / остановить стрим": "Start / Stop Stream",
    "Запускает или останавливает демонстрацию экрана.": "Starts or stops screen sharing.",
    "Активировать оверлей участников": "Toggle Member Overlay",
    "Показывает или скрывает игровой оверлей поверх окон.": "Shows or hides the game overlay on top of windows.",
    "Закрепить / перетащить оверлей": "Lock / Move Overlay",
    "Разблокирует или фиксирует позицию оверлея на экране.": "Unlocks or pins the overlay position on screen.",
    "Свернуть / развернуть чат канала": "Toggle Channel Chat",
    "Скрывает или раскрывает правую боковую панель чата.": "Hides or shows the right chat panel.",
    "Показать / свернуть окно Kimerra": "Show / Minimize Kimerra",
    "Быстрое переключение окна поверх или из полноэкранной игры.": "Quickly switches Kimerra window above or back to a fullscreen game.",
    "Отключиться от комнаты": "Disconnect from Room",
    "Мгновенно завершает текущий звонок.": "Immediately ends the current call.",

    // Game Overlay
    "Игровой оверлей участников": "In-Game Member Overlay",
    "Включить оверлей поверх окон и игр": "Enable Overlay Above Windows & Games",
    "Отображает список участников комнаты, статусы микрофона и стрима поверх других программ (не мешает кликам)": "Shows room members, mic and stream statuses over other apps (click-through)",
    "Показывать только во время голосового звонка": "Show only during voice call",
    "Когда открыта эта вкладка настроек, всегда активен живой предпросмотр": "Live preview is always active while this settings tab is open",
    "Расположение и перетаскивание мышью": "Position & Dragging",
    "Выберите угол экрана или разблокируйте для перетаскивания в любое место": "Pick a screen corner or unlock to drag anywhere",
    "Перетащите оверлей мышью в нужное место, затем закрепите": "Drag the overlay to where you want it, then lock",
    "Переместить мышью": "Unlock to Move",
    "Закрепить позицию": "Lock Position",
    "Сверху слева": "Top Left",
    "Сверху справа": "Top Right",
    "Снизу слева": "Bottom Left",
    "Снизу справа": "Bottom Right",
    "Режим отображения участников": "Member Display Mode",
    "Кто показывается в списке поверх экрана": "Who is shown in the overlay list",
    "Все участники": "All Members",
    "Только с микро / LIVE": "Speaking / LIVE Only",
    "Компактный список": "Compact List",
    "Размер аватарок": "Avatar Size",
    "Фон-подложка и рамка": "Background & Border",
    "Тёмная плашка за каждым участником (по умолчанию отключено для чистого вида)": "Dark pill behind each member (off by default for a clean look)",
    "Заголовок комнаты сверху": "Room Title Header",
    "Показывать название комнаты над списком участников": "Show room name above the member list",
    "Индикаторы статуса (В сети / Отошёл / DND)": "Status Dots (Online / Idle / DND)",
    "Уведомляющие значки (стрим, камера, микрофон, звук)": "Status Badges (Stream, Camera, Mic, Audio)",
    "Показывать роли рядом с ником": "Show Roles Near Nickname",

    // HD Stream settings
    "Настройки HD-стрима": "HD Stream Settings",
    "Захват экрана до 2K 60 FPS с CBR-битрейтом и Pro Audio Stereo прямо внутри Kimerra (или через Meshcast SFU при 3+ зрителях).": "Screen capture up to 2K 60 FPS with CBR bitrate and Pro Audio Stereo inside Kimerra (or Meshcast SFU for 3+ viewers).",
    "Режим стрима по умолчанию": "Default Stream Mode",
    "Телемост (Стандарт)": "Telemost (Standard)",
    "Kimerra Interactive (Удалённый доступ)": "Kimerra Interactive (Remote Control)",
    "Кодек стрима": "Stream Codec",
    "H.264 (GPU / Низкая задержка)": "H.264 (GPU / Low Latency)",
    "VP9 (Высокая чёткость)": "VP9 (High Clarity)",
    "AV1 (Макс. сжатие)": "AV1 (Max Compression)",
    "Meshcast SFU по умолчанию (3+ зрителей)": "Default Meshcast SFU (3+ viewers)",
    "Отправляет поток на SFU-узел один раз вместо нескольких копий — экономит ЦП и исходящий канал": "Uploads a single stream to the SFU node instead of multiple peer copies — saves CPU and upload bandwidth",
    "Разрешение по умолчанию": "Default Resolution",
    "Целевой FPS и кодек (DXGI)": "Target FPS & Codec (DXGI)",
    "Для 1080p60 оптимально 10–16 Мбит/с, для 2K60 — 15–25 Мбит/с": "Optimal: 10–16 Mbps for 1080p60, 15–25 Mbps for 2K60",
    "Оптимизация потока": "Stream Optimization",
    "«Плавность» сохраняет 60 FPS в играх, «Чёткость» сохраняет резкость мелкого текста": "Motion keeps 60 FPS in games; Sharpness keeps small text crisp",
    "Захватывать курсор мыши": "Capture Mouse Cursor",
    "Передавать стереозвук системы и игр": "Stream System & Game Stereo Audio",
    "Улучшайзеры изображения и звук стрима (0–200%)": "Video Enhancers & Stream Volume (0–200%)",
    "Показывать телеметрию потока (FPS, Мбит/с, мс)": "Show Stream Telemetry (FPS, Mbps, ms)",
    "Свой TURN-сервер (опционально для жёсткого NAT)": "Custom TURN Server (optional for strict NAT)",

    // Sounds, Poke & Notifications
    "Звуковые эффекты Discord": "Discord Sound Effects",
    "Вход, выход, мьют, deafen, запуск стрима": "Join, leave, mute, deafen, stream start",
    "Тест: Вход": "Test: Join",
    "Тест: Выход": "Test: Leave",
    "Тест: Мьют": "Test: Mute",
    "Тест: Стрим": "Test: Stream",
    "Звук «Типнуть» (Tip)": "Tip Sound",
    "Этот звук прозвучит у вас, когда другой участник нажмёт ПКМ → «Типнуть»": "Plays when another member right-clicks you → Tip",
    "Тычки (Poke — без звука)": "Pokes (Silent Screen Flash)",
    "Выводит на экран сообщение/эмодзи без звукового сигнала (ПКМ по участнику → «Тыкнуть»)": "Flashes a silent message/emoji on screen (right-click member → Poke)",
    "Мой текст для исходящих тычек": "Custom Outgoing Poke Text",
    "Например: Алло, проснись!": "e.g. Hey, wake up!",
    "Эмодзи": "Emoji",
    "Размер входящей тычки": "Incoming Poke Size",
    "Маленький": "Small",
    "Средний": "Medium",
    "Крупный": "Large",
    "Расположение на экране": "Screen Position",
    "По центру (по умолчанию)": "Center (default)",
    "Сверху по центру": "Top Center",
    "Снизу по центру": "Bottom Center",
    "Запретить принимать входящие тычки": "Block Incoming Pokes",
    "Полностью блокирует всплывающие тычки от других участников": "Completely blocks incoming poke popups from other members",
    "Уведомления": "Notifications",
    "Уведомления и подсказки от Яндекс Телемоста": "Yandex Telemost Notifications & Tips",
    "Системные уведомления, всплывашки и обучающие карточки Телемоста (по умолчанию выключено)": "System notifications, popups and onboarding hints from Telemost (off by default)",
    "Показывать уведомление об обновлении Kimerra сверху": "Show Kimerra update banner at top",
    "Верхняя полоса при выходе новой версии Kimerra на GitHub": "Top bar when a new Kimerra release is available on GitHub",

    // System & Updates & About
    "Аппаратное ускорение GPU": "GPU Hardware Acceleration",
    "Использует видеокарту для плавного видео, стримов и интерфейса (рекомендуется)": "Uses GPU for smooth video, streams and UI (recommended)",
    "Чтобы применить изменение аппаратного ускорения GPU, перезапустите Kimerra.": "Restart Kimerra to apply the GPU hardware acceleration change.",
    "Перезапустить Kimerra": "Restart Kimerra",
    "Запускать Kimerra при запуске ПК": "Launch Kimerra on Windows Startup",
    "Автозапуск вместе с Windows (по умолчанию выключено)": "Auto-start with Windows (off by default)",
    "Проверка...": "Checking...",
    "Проверить обновления": "Check for Updates",
    "Автоматически проверять обновления при запуске": "Automatically check for updates on launch",
    "Уведомляет при выходе новой версии на GitHub": "Notifies when a new release appears on GitHub",
    "Автоматически скачивать и устанавливать обновления": "Automatically download and install updates",
    "Автообновление при обнаружении нового релиза": "Auto-update when a new release is found",
    "Портативный режим (Единый файл KimerraPortable.exe):": "Portable Mode (Single-file KimerraPortable.exe):",
    "при обновлении Kimerra с GitHub загружается только компактная часть самой оболочки (~1.4 МБ через HTTP Range), а ваш аккаунт и встроенный Телемост переносятся внутри одного .exe без лишних файлов на ПК.": "updating Kimerra from GitHub downloads only the compact wrapper (~1.4 MB via HTTP Range), keeping your account and embedded Telemost inside one single .exe with zero leftovers.",
    "Если сам Яндекс Телемост обновится внутри сессии, Kimerra автоматически встроит обновлённый Телемост обратно в единый KimerraPortable.exe и удалит все временные/системные следы.": "If Yandex Telemost updates during a session, Kimerra automatically packs the updated Telemost back into the single KimerraPortable.exe and removes all traces.",
    "Встроенный Яндекс Телемост (Zero-Trace)": "Embedded Yandex Telemost (Zero-Trace)",
    "Проверить Телемост": "Check Telemost",
    "Обновление скачивается и распаковывается в песочнице с сохранением входа и удалением всех следов": "Updates are downloaded and unpacked inside the sandbox preserving sign-in and leaving zero traces",
    "Пользователей Kimerra": "Kimerra Users",
    "Анонимный счётчик установок (защищён от накрутки перезаходами и сменой аккаунта)": "Anonymous unique install counter",
    "Обновить счётчик": "Refresh Counter",
    "Загрузка...": "Loading...",
    "Нет связи со счётчиком": "Counter offline",
    "Приватность и хранение данных:": "Privacy & Data Storage:",
    "Kimerra не собирает и не отправляет ваши личные данные.": "Kimerra does not collect or transmit your personal data.",
    "Все каналы, комнаты, роли, баны, аватарки и сообщения хранятся исключительно на серверах Яндекс Телемоста — при переустановке ПК или смене устройства всё сохраняется автоматически.": "All channels, rooms, roles, bans, avatars and messages live exclusively on Yandex Telemost servers.",
    "Переключиться в классический Телемост": "Switch to Classic Telemost",
    "Выйти из Kimerra": "Quit Kimerra",

    // Activities
    "💾 Сохранить": "💾 Save PNG",
    "💬 Скинуть в чат": "💬 Send to Chat",
    "Очистить": "Clear",
    "Открыть": "Open",
    "Загрузка...": "Loading...",
    "+ Очередь": "+ Queue",
    "▶ Играть": "▶ Play",
    "⏸ Пауза": "⏸ Pause",
    "🔄 Синхр.": "🔄 Sync",
    "🔀 Альт. плеер": "🔀 Alt Player",
    "😀 Стикер": "😀 Sticker",
    "Пустить": "Send",
    "+ Добавить": "+ Add",
    "📁 Файл": "📁 File",
    "Очередь треков пуста": "Track queue is empty",
    "Сбросить фильтры": "Reset Filters",
    "Админ": "Admin",
    "Администратор": "Admin",
    "Модер": "Mod",
    "Участник": "Member",
    "Участники": "Members",
    "Включить вкладку": "Enable Tab",
    "Заглушить вкладку для себя": "Mute tab for me",
    "Добро пожаловать в Kimerra": "Welcome to Kimerra",
    "Discord-оболочка поверх Яндекс Телемоста. Создайте свой канал или вступите по приглашению.": "Discord-style shell over Yandex Telemost. Create a channel or join by invite link.",
    "Подключение к комнате Яндекс Телемоста...": "Connecting to Yandex Telemost room...",
    "Вы в голосовой комнате. Видео и демонстрация экрана отображаются здесь.": "You are in the voice room. Video and screen sharing appear here.",
    "Стрим и видео транслируются в окне Telemost": "Stream & video are shown in the Telemost window",
    "📺 Трансляции": "📺 Streams",
    "Трансляции": "Streams",
    "В ЭФИРЕ": "LIVE",
    "Смотреть трансляцию": "Watch Stream",
    "Активные трансляции": "Active Streams",
    "Сейчас никто не стримит": "No active streams right now",
    "Начать стрим": "Start Stream",
    "Получаем видеопоток…": "Resolving video stream…",
    "Тяните границу чата мышью или настройте ползунком (220–620 px)": "Drag the chat border or use the slider (220–620 px)",
    "▼ Скрыть": "▼ Hide",
    "▲ Панель": "▲ Panel",
    "Скрыть нижнюю панель": "Hide bottom bar",
    "Развернуть панель стрима": "Expand stream bar",
    "На весь экран монитора": "Monitor Fullscreen",
    "🗑️ Удалить канал навсегда": "🗑️ Delete Channel Permanently",
    "🗑️ Удалить канал": "🗑️ Delete Channel",
    "🗑️ Удалить навсегда": "🗑️ Delete Permanently",
    "Удаление канала": "Delete Channel",
    "Удаление...": "Deleting...",
    "Опасная зона": "Danger Zone",
    "Удаляет канал, все комнаты и консоль для всех участников": "Deletes the channel, all rooms and console chat for all members",
    "Качество видео": "Video Quality",
    "Скорость (синхронно)": "Playback Speed (synced)",
    "Аудиодорожка": "Audio Track",
    "Субтитры": "Subtitles",
    "Авто": "Auto",
    "Резервный поток": "Fallback Stream",
    "Переключить": "Switch",
    "Картинка в картинке (PiP)": "Picture-in-Picture (PiP)",
    "Остановить видео для всех": "Stop video for everyone",
    "Синхронизировать с комнатой": "Sync with room",
    "Настройки видео (качество, скорость, дорожки)": "Video settings (quality, speed, tracks)",
    "Выйти из полного экрана (Esc)": "Exit Fullscreen (Esc)",
    "Стримы": "Streams",
    "Настройки стримов": "Stream Settings",
    "Включить эффекты голоса": "Enable Voice Effects",
    "Нативное (Макс. качество)": "Native (Max Quality)",
    "Нативное (Макс.)": "Native (Max)",
    "Нативное (Макс. качество • VBR до 50+ Мбит/с)": "Native (Max Quality • VBR 50+ Mbps)",
    "Вид Kimerra": "Kimerra View",
    "Видео Телемоста": "Telemost Video",
    "Стиль оверлея": "Overlay Style",
    "Стекло": "Glass",
    "Капсулы": "Pills",
    "Минимализм": "Minimal",
    "Карточка": "Card",
    "Запрос на управление экраном": "Screen control request",
    "Дать доступ": "Grant Access",
    "Отклонить": "Deny",
    "Управляют экраном:": "Controlling screen:",
    "Отозвать всех": "Revoke All",
    "Отпустить клавиши": "Release Keys",
    "Вписать": "Fit",
    "Растянуть": "Stretch",
    "В хост": "To Host",
    "С хоста": "From Host",
    "Эффекты голоса": "Voice Effects",
    "Выкл.": "Off",
    "Режим по умолчанию": "Default Mode",
    "Телемост (Стандарт)": "Telemost (Standard)",
    "Просмотр и сеть": "Viewer & Network"
  };

  const DICT_EN_LOWER = Object.create(null);
  for (const [k, v] of Object.entries(DICT_EN)) {
    DICT_EN_LOWER[k.toLowerCase()] = v;
  }

  const STATUS_MAP_EN = {
    "В сети": "Online",
    "Отошёл": "Idle",
    "Не беспокоить": "Do Not Disturb",
    "Не в сети": "Offline"
  };
  const ROLE_MAP_EN = {
    "Админ": "Admin",
    "Модер": "Mod",
    "Участник": "Member"
  };

  const REGEX_EN = [
    [/^Голосовые комнаты \((\d+\/\d+)\)$/, "Voice Rooms ($1)"],
    [/^Участники \((\d+)\)$/, "Members ($1)"],
    [/^Личные сообщения \((\d+)\)$/, "Direct Messages ($1)"],
    [/^Забаненные \((\d+)\)$/, "Banned ($1)"],
    [/^Создать комнату \((\d+\/\d+)\)$/, "Create Room ($1)"],
    [/^(\d+) в звонке$/, "$1 in call"],
    [/^(Админ|Модер|Участник)\s*•\s*(В сети|Отошёл|Не беспокоить|Не в сети)$/, (_, r, s) => `${ROLE_MAP_EN[r] || r} • ${STATUS_MAP_EN[s] || s}`],
    [/^(@?\S+)\s*•\s*Статус:\s*(.+)$/, (_, u, s) => `${u} • Status: ${STATUS_MAP_EN[s.trim()] || s}`],
    [/^Статус:\s*(.+)$/, (_, s) => `Status: ${STATUS_MAP_EN[s.trim()] || s}`],
    [/^Автоопределение запущенной игры включено \(сейчас:\s*(.+)\)$/, "Game auto-detection enabled (now: $1)"],
    [/^Масштаб интерфейса \((\d+%)\)$/, "Interface Scale ($1)"],
    [/^Ширина панели комнат \((\d+) px\)$/, "Sidebar Width ($1 px)"],
    [/^Ширина правого чата \((\d+) px\)$/, "Chat Width ($1 px)"],
    [/^Битрейт(?:\s+видео)?:\s*(.+?)(?:\s*Мбит\/с)?$/, (_, v) => `Bitrate: ${v} Mbps`],
    [/^Громкость саундпада \((\d+%)\)$/, "Soundpad Volume ($1)"],
    [/^Громкость эффектов \((\d+%)\)$/, "Sound Effects Volume ($1)"],
    [/^Громкость Типов \((\d+%)\)$/, "Tip Volume ($1)"],
    [/^Громкость просмотра стрима \((\d+%)\)$/, "Stream Playback Volume ($1)"],
    [/^Прозрачность оверлея \((\d+%)\)$/, "Overlay Opacity ($1)"],
    [/^Резкость картинки \((\d+%)\)$/, "Sharpness ($1)"],
    [/^Яркость \((.+)\)$/, "Brightness ($1)"],
    [/^Контрастность \((.+)\)$/, "Contrast ($1)"],
    [/^Насыщенность цветов \((.+)\)$/, "Saturation ($1)"],
    [/^Текущая версия:\s*(.+)$/, "Current version: $1"],
    [/^Режим:\s*(.+)$/, (_, m) => `Mode: ${m.includes("Portable") ? "Portable (Single KimerraPortable.exe)" : m.includes("Патч") ? "Patch (Kimerra.exe)" : m}`],
    [/^Репозиторий:\s*(.+)$/, "Repository: $1"],
    [/^У вас установлена последняя версия \((.+)\)\.$/, "You have the latest version installed ($1)."],
    [/^Доступна новая версия Kimerra (.+)!$/, "New Kimerra $1 available!"],
    [/^Встроенная версия:\s*(.+)$/, "Embedded version: $1"],
    [/^•\s*Последняя на сервере Яндекса:\s*(.+)$/, "• Latest on Yandex server: $1"],
    [/^Встроенный Яндекс Телемост актуален \((.+)\)\.$/, "Embedded Yandex Telemost is up to date ($1)."],
    [/^Обновления(\s*•)$/, "Updates$1"],
    [/^([\d\s.,]+)\s*уник\.\s*чел\.$/, "$1 unique users"],
    [/^Играет в (.+)$/, "Playing $1"],
    [/^Сейчас в игре:\s*(.*)$/, "Playing: $1"],
    [/^Вкладка «(.+)» заглушена$/, "Tab \"$1\" is muted"],
    [/^💬 Danmaku:\s*(Вкл|Выкл)$/, (_, v) => `💬 Danmaku: ${v === "Вкл" ? "On" : "Off"}`]
  ];

  class I18nManager {
    constructor() {
      const saved = localStorage.getItem("tc_lang");
      this.lang = saved === "en" ? "en" : "ru";
      if (typeof document !== "undefined" && document.documentElement) {
        document.documentElement.lang = this.lang;
      }
    }

    setLang(nextLang) {
      const clean = nextLang === "en" ? "en" : "ru";
      if (clean === this.lang) return;
      this.lang = clean;
      try { localStorage.setItem("tc_lang", clean); } catch {}
      if (typeof document !== "undefined" && document.documentElement) {
        document.documentElement.lang = clean;
      }
      if (NS.UI && typeof NS.UI.onLanguageChanged === "function") {
        NS.UI.onLanguageChanged();
      }
    }

    t(ruText) {
      const s = String(ruText == null ? "" : ruText);
      if (this.lang !== "en") return s;
      const trimmed = s.trim();
      if (!trimmed) return s;
      if (Object.prototype.hasOwnProperty.call(DICT_EN, trimmed)) {
        return s.replace(trimmed, DICT_EN[trimmed]);
      }
      const lower = trimmed.toLowerCase();
      if (Object.prototype.hasOwnProperty.call(DICT_EN_LOWER, lower)) {
        const val = DICT_EN_LOWER[lower];
        const isAllUpper = trimmed === trimmed.toUpperCase() && trimmed !== trimmed.toLowerCase();
        return s.replace(trimmed, isAllUpper ? val.toUpperCase() : val);
      }
      for (const [re, rep] of REGEX_EN) {
        if (re.test(trimmed)) {
          const mapped = typeof rep === "function" ? trimmed.replace(re, rep) : trimmed.replace(re, rep);
          return s.replace(trimmed, mapped);
        }
      }
      return s;
    }

    translateSubtree(root) {
      if (!root || this.lang !== "en") return;
      const doc = root.ownerDocument || document;
      const filter = {
        acceptNode: (node) => {
          const p = node.parentElement;
          if (!p) return NodeFilter.FILTER_REJECT;
          if (p.tagName === "SCRIPT" || p.tagName === "STYLE") return NodeFilter.FILTER_REJECT;
          if (p.closest && p.closest("[data-tc-no-i18n='1']")) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
      };
      try {
        const w = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, filter);
        let n;
        while ((n = w.nextNode())) {
          const orig = n.nodeValue;
          if (!orig || !/[А-Яа-яЁё]/.test(orig)) continue;
          const next = this.t(orig);
          if (next !== orig) n.nodeValue = next;
        }
      } catch {}

      try {
        const els = [root, ...(root.querySelectorAll ? root.querySelectorAll("[title],[placeholder]") : [])];
        for (const el of els) {
          if (!el || (el.closest && el.closest("[data-tc-no-i18n='1']"))) continue;
          const ttl = el.getAttribute && el.getAttribute("title");
          if (ttl && /[А-Яа-яЁё]/.test(ttl)) {
            const nt = this.t(ttl);
            if (nt !== ttl) el.setAttribute("title", nt);
          }
          const ph = el.getAttribute && el.getAttribute("placeholder");
          if (ph && /[А-Яа-яЁё]/.test(ph)) {
            const np = this.t(ph);
            if (np !== ph) el.setAttribute("placeholder", np);
          }
        }
      } catch {}
    }
  }

  NS.I18n = new I18nManager();
})();
