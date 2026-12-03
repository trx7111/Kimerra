(function () {
  "use strict";

  const NS = (window.Kimerra = window.TeleCord = window.YanTrixcord = window.Kimerra || window.TeleCord || {});

  const DICT_EN = {
    "Настройки": "Settings",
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
    "Обновления": "Updates",
    "О Kimerra": "About Kimerra",
    "Главная": "Home",
    "Личные чаты": "Direct Messages",
    "Друзья": "Friends",
    "В сети": "Online",
    "Отошёл": "Idle",
    "Не беспокоить": "Do Not Disturb",
    "Не в сети": "Offline",
    "Все": "All",
    "Добавить друга": "Add Friend",
    "Чат": "Chat",
    "Пригласить": "Invite",
    "В центре": "Embedded",
    "Весь экран": "Fullscreen",
    "Окно": "Popout",
    "Выйти из полного экрана": "Exit Fullscreen",
    "Выйти из полного экрана (Esc)": "Exit Fullscreen (Esc)",
    "Вернуться в Kimerra": "Return to Kimerra",
    "Комната свободна": "Room is empty",
    "Войти в комнату": "Join Room",
    "Смотреть стрим": "Watch Stream",
    "Создать / Войти": "Create / Join",
    "Создать комнату": "Create Room",
    "Создать канал": "Create Channel",
    "Вступить в канал": "Join Channel",
    "Сохранить": "Save",
    "Отмена": "Cancel",
    "Закрыть": "Close",
    "Стоп": "Stop",
    "Остановить": "Stop",
    "Обновить": "Update",
    "Проверить": "Check",
    "Микрофон": "Microphone",
    "Камера": "Camera",
    "Стрим (Демонстрация экрана)": "Stream (Screen Share)",
    "Отключить звук (Deafen)": "Deafen",
    "Голосовая связь": "Voice Connected",
    "Без эффекта": "No Effect",
    "Эффект голоса": "Voice FX",
    "Демонстрация экрана": "Screen Share",
    "Запустить стрим": "Start Stream",
    "Выберите экран или окно": "Choose a Screen or Window",
    "Разрешение": "Resolution",
    "Кодек": "Codec",
    "Режим": "Mode",
    "Плавность (Игры)": "Motion (Games)",
    "Чёткость (Текст)": "Sharpness (Text)",
    "Звук (Pro Stereo)": "Audio (Pro Stereo)",
    "Курсор": "Cursor",
    "Громкость стрима": "Stream Volume",
    "Громкость голоса": "User Volume",
    "Заглушён": "Muted",
    "Личное сообщение": "Direct Message",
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
    "🎙 Whisper (Рация)": "🎙 Whisper (Walkie-Talkie)",
    "Убрать Whisper": "Remove Whisper",
    "📞 Звонок": "📞 Call",
    "🏠 Обзор": "🏠 Overview",
    "Кинотеатр": "Cinema",
    "Диджей": "DJ Deck",
    "Дополнительные вкладки канала": "Channel Activity Tabs",
    "Показывать текущую игру рядом с ником": "Show current game near nickname",
    "Язык интерфейса": "Interface Language",
    "Тема оформления": "Theme",
    "Акцентный цвет": "Accent Color",
    "Звуковые эффекты Discord": "Discord Sound Effects",
    "Тычки (Poke — без звука)": "Pokes (Silent Screen Flash)",
    "Мой текст для исходящих тычек": "Custom Outgoing Poke Text",
    "Эмодзи": "Emoji",
    "Размер входящей тычки": "Incoming Poke Size",
    "Маленький": "Small",
    "Средний": "Medium",
    "Крупный": "Large",
    "Расположение на экране": "Screen Position",
    "По центру (по умолчанию)": "Center (default)",
    "Сверху по центру": "Top Center",
    "Снизу по центру": "Bottom Center",
    "Сверху слева": "Top Left",
    "Сверху справа": "Top Right",
    "Снизу слева": "Bottom Left",
    "Снизу справа": "Bottom Right",
    "Запретить принимать входящие тычки": "Block Incoming Pokes",
    "💾 Сохранить": "💾 Save PNG",
    "💬 Скинуть в чат": "💬 Send to Chat",
    "Очистить": "Clear",
    "Открыть": "Open",
    "+ Очередь": "+ Queue",
    "▶ Играть": "▶ Play",
    "⏸ Пауза": "⏸ Pause",
    "🔄 Синхр.": "🔄 Sync",
    "😀 Стикер": "😀 Sticker",
    "Пустить": "Send",
    "+ Добавить": "+ Add",
    "📁 Файл": "📁 File",
    "Очередь треков пуста": "Track queue is empty",
    "Уведомления": "Notifications",
    "Сбросить фильтры": "Reset Filters",
    "Админ": "Admin",
    "Модер": "Mod",
    "Участник": "Member",
    "Участники": "Members",
    "Включить вкладку": "Enable Tab"
  };

  const REGEX_EN = [
    [/^Голосовые комнаты \((\d+\/\d+)\)$/, "Voice Rooms ($1)"],
    [/^Участники \((\d+)\)$/, "Members ($1)"],
    [/^Личные сообщения \((\d+)\)$/, "Direct Messages ($1)"],
    [/^Забаненные \((\d+)\)$/, "Banned ($1)"],
    [/^Создать комнату \((\d+\/\d+)\)$/, "Create Room ($1)"],
    [/^(\d+) в звонке$/, "$1 in call"],
    [/^Масштаб интерфейса \((\d+%)\)$/, "Interface Scale ($1)"],
    [/^Ширина панели комнат \((\d+) px\)$/, "Sidebar Width ($1 px)"],
    [/^Ширина правого чата \((\d+) px\)$/, "Chat Width ($1 px)"],
    [/^Битрейт:\s*(.+)$/, "Bitrate: $1"],
    [/^Громкость Типов \((\d+%)\)$/, "Tip Volume ($1)"],
    [/^Громкость эффектов \((\d+%)\)$/, "Sound Volume ($1)"],
    [/^Текущая версия:\s*(.+)$/, "Current version: $1"],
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
