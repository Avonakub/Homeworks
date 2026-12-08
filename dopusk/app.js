(function () {
  "use strict";

  var tg = null;
  var STORAGE_KEY = "dopusk.v1";
  var SAMPLE_ID = "sample-octavia";

  var DOC_TYPES = {
    dopusk: { label: "Допуск / техосмотр", short: "Допуск" },
    osago: { label: "Автогражданка", short: "Страховка" },
    extinguisher: { label: "Огнетушитель", short: "Огнетушитель" },
    firstaid: { label: "Аптечка", short: "Аптечка" },
    license: { label: "Водительские права", short: "Права" },
    passport: { label: "Паспорт", short: "Паспорт" },
    med: { label: "Медсправка", short: "Медсправка" }
  };

  var CAR_DOCS = ["dopusk", "osago", "extinguisher", "firstaid"];
  var PERSON_DOCS = ["license", "passport", "med"];

  function uid() {
    return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  }

  function minskParts(date) {
    date = date || new Date();
    var map = {};
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Minsk",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(date).forEach(function (p) {
      map[p.type] = p.value;
    });
    return map;
  }

  function todayISO() {
    var p = minskParts();
    return p.year + "-" + p.month + "-" + p.day;
  }

  function yearNow() {
    return Number(minskParts().year);
  }

  function daysUntil(iso) {
    if (!iso) return null;
    var p = minskParts();
    var today = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day));
    var bits = iso.split("-").map(Number);
    var then = Date.UTC(bits[0], bits[1] - 1, bits[2]);
    return Math.round((then - today) / 86400000);
  }

  function addMonths(iso, months) {
    var bits = iso.split("-").map(Number);
    var d = new Date(Date.UTC(bits[0], bits[1] - 1, bits[2]));
    d.setUTCMonth(d.getUTCMonth() + months);
    var y = d.getUTCFullYear();
    var m = String(d.getUTCMonth() + 1).padStart(2, "0");
    var day = String(d.getUTCDate()).padStart(2, "0");
    return y + "-" + m + "-" + day;
  }

  function formatDate(iso) {
    if (!iso) return "нет даты";
    var bits = iso.split("-");
    return bits[2] + "." + bits[1] + "." + bits[0];
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function carAge(year) {
    if (!year) return null;
    return yearNow() - Number(year);
  }

  function dopuskMonths(year, use) {
    var age = carAge(year);
    if (age == null || age < 0) return 12;
    if (use === "taxi") return age >= 5 ? 6 : 12;
    if (age < 3) return 36;
    if (age < 10) return 24;
    return 12;
  }

  function dopuskHint(year, use) {
    var months = dopuskMonths(year, use);
    var age = carAge(year);
    if (age == null) return "Укажи год выпуска — подскажу типичный срок допуска.";
    if (use === "taxi") {
      return "Такси: допуск обычно на " + months + " мес. (возраст " + age + " лет, включая год выпуска — по правилам РБ).";
    }
    return "Личный легковой " + year + " г.: допуск обычно на " + months + " мес. Смотри дату на бланке — это напоминалка, не Белтехосмотр.";
  }

  function sampleState() {
    var t = todayISO();
    return {
      version: 1,
      sample: true,
      cars: [
        {
          id: SAMPLE_ID,
          name: "Skoda Октавия",
          plate: "1234 AB-7",
          year: 2016,
          use: "personal",
          docs: [
            { id: "s1", type: "dopusk", expires: addMonths(t, 1) },
            { id: "s2", type: "osago", expires: addMonths(t, 4) },
            { id: "s3", type: "extinguisher", expires: addMonths(t, -2) },
            { id: "s4", type: "firstaid", expires: addMonths(t, 8) }
          ]
        }
      ],
      papers: [
        { id: "p1", type: "license", expires: addMonths(t, 18), note: "категория B" }
      ]
    };
  }

  function emptyState() {
    return { version: 1, sample: false, cars: [], papers: [] };
  }

  var state = emptyState();
  var view = { page: "home", carId: null };

  function allDeadlines() {
    var items = [];
    state.cars.forEach(function (car) {
      (car.docs || []).forEach(function (doc) {
        if (!doc.expires) return;
        items.push({
          key: "c-" + car.id + "-" + doc.id,
          kind: "car",
          carId: car.id,
          title: DOC_TYPES[doc.type] ? DOC_TYPES[doc.type].short : doc.type,
          subtitle: carName(car),
          type: doc.type,
          expires: doc.expires,
          days: daysUntil(doc.expires)
        });
      });
    });
    (state.papers || []).forEach(function (doc) {
      if (!doc.expires) return;
      items.push({
        key: "p-" + doc.id,
        kind: "paper",
        title: DOC_TYPES[doc.type] ? DOC_TYPES[doc.type].short : doc.type,
        subtitle: doc.note || "личный документ",
        type: doc.type,
        expires: doc.expires,
        days: daysUntil(doc.expires)
      });
    });
    items.sort(function (a, b) { return a.days - b.days; });
    return items;
  }

  function carName(car) {
    if (car.plate) return car.name + " · " + car.plate;
    return car.name;
  }

  function tone(days) {
    if (days == null) return "ok";
    if (days < 0) return "bad";
    if (days <= 30) return "warn";
    return "ok";
  }

  function daysLabel(days) {
    if (days == null) return "нет даты";
    if (days < 0) return "просрочено на " + Math.abs(days) + " дн.";
    if (days === 0) return "сегодня";
    if (days === 1) return "завтра";
    return "ещё " + days + " дн.";
  }

  function pillClass(days) {
    var t = tone(days);
    return "pill " + (t === "ok" ? "ok" : t === "warn" ? "warn" : "bad");
  }

  function insideTelegram() {
    return !!(tg && tg.initData);
  }

  function persist(cb) {
    var raw = JSON.stringify(state);
    try { localStorage.setItem(STORAGE_KEY, raw); } catch (e) {}
    if (insideTelegram() && tg.CloudStorage && tg.CloudStorage.setItem) {
      var done = false;
      var finish = function () {
        if (done) return;
        done = true;
        if (cb) cb();
      };
      setTimeout(finish, 400);
      tg.CloudStorage.setItem(STORAGE_KEY, raw, finish);
      return;
    }
    if (cb) cb();
  }

  function loadLocal() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (e) {
      return null;
    }
  }

  function applyLoaded(data) {
    if (data && data.version === 1 && (data.cars || data.papers)) {
      state = data;
      if (!state.cars) state.cars = [];
      if (!state.papers) state.papers = [];
    } else {
      state = sampleState();
    }
    render();
  }

  function load() {
    if (insideTelegram() && tg.CloudStorage && tg.CloudStorage.getItem) {
      var settled = false;
      var finish = function (data) {
        if (settled) return;
        settled = true;
        applyLoaded(data || loadLocal() || sampleState());
      };
      setTimeout(function () { finish(loadLocal()); }, 400);
      tg.CloudStorage.getItem(STORAGE_KEY, function (err, value) {
        if (!err && value) {
          try {
            finish(JSON.parse(value));
            return;
          } catch (e) {}
        }
        finish(loadLocal() || sampleState());
      });
      return;
    }
    applyLoaded(loadLocal() || sampleState());
  }

  function findCar(id) {
    return state.cars.find(function (c) { return c.id === id; });
  }

  function goHome() {
    view = { page: "home" };
    render();
  }

  function statusWord(days) {
    if (days < 0) return "Просрочено";
    if (days === 0) return "Истекает сегодня";
    if (days <= 7) return "Горит";
    if (days <= 30) return "Скоро";
    return "В порядке";
  }

  function renderHome() {
    var items = allDeadlines();
    var next = items[0];
    var carsHtml = state.cars.map(function (car) {
      var soonest = (car.docs || []).filter(function (x) { return x.expires; }).map(function (x) {
        return daysUntil(x.expires);
      }).sort(function (a, b) { return a - b; })[0];
      var days = soonest == null ? null : soonest;
      return (
        '<button class="row" data-open-car="' + escapeHtml(car.id) + '">' +
          '<div><div class="name">' + escapeHtml(car.name) + '</div>' +
          '<div class="meta">' + escapeHtml((car.plate || "без номера") + (car.year ? " · " + car.year : "")) + '</div></div>' +
          '<span class="' + pillClass(days) + '">' + escapeHtml(daysLabel(days)) + "</span>" +
        "</button>"
      );
    }).join("");

    var papersHtml = (state.papers || []).map(function (doc) {
      var days = daysUntil(doc.expires);
      return (
        '<button class="row" data-open-paper="' + escapeHtml(doc.id) + '">' +
          '<div><div class="name">' + escapeHtml(DOC_TYPES[doc.type] ? DOC_TYPES[doc.type].label : doc.type) + "</div>" +
          '<div class="meta">' + escapeHtml(formatDate(doc.expires) + (doc.note ? " · " + doc.note : "")) + "</div></div>" +
          '<span class="' + pillClass(days) + '">' + escapeHtml(daysLabel(days)) + "</span>" +
        "</button>"
      );
    }).join("");

    var hero;
    if (!next) {
      hero = '<div class="hero"><div class="kicker">Сроки</div><h1 class="days" style="font-size:32px">Пока пусто</h1><p class="meta">Добавь машину или паспорт — посчитаю, сколько дней осталось.</p></div>';
    } else {
      var cls = tone(next.days) === "bad" ? " overdue" : tone(next.days) === "warn" ? " soon" : "";
      var num = next.days < 0 ? Math.abs(next.days) : next.days;
      var unit = next.days < 0 ? " дн. просрочки" : " дней";
      hero =
        '<div class="hero' + cls + '">' +
          '<div class="kicker">' + escapeHtml(statusWord(next.days)) + "</div>" +
          '<div class="days">' + escapeHtml(String(num)) + "<small>" + escapeHtml(unit) + "</small></div>" +
          "<p>" + escapeHtml(next.title + " · " + next.subtitle) + "<br>до " + escapeHtml(formatDate(next.expires)) + "</p>" +
        "</div>";
    }

    var sampleBanner = state.sample
      ? '<div class="banner">Это <b>пример</b>, чтобы было видно, как выглядит срок. Добавь свою машину — пример можно убрать.</div>'
      : "";

    return (
      '<div class="top"><h1>Допуск</h1><div class="spacer"></div>' +
        (state.sample ? '<button class="ghost" data-clear-sample aria-label="Убрать пример">✕</button>' : "") +
      "</div>" +
      sampleBanner +
      hero +
      '<div class="section"><h2>Машины</h2></div>' +
      '<div class="list">' + (carsHtml || '<p class="hint">Пока нет машин.</p>') + "</div>" +
      '<div class="section"><h2>Документы</h2></div>' +
      '<div class="list">' + (papersHtml || '<p class="hint">Права, паспорт, медсправка — если хочешь напоминалку и на них.</p>') + "</div>" +
      '<div class="actions">' +
        '<button class="btn" data-go="new-car">Добавить машину</button>' +
        '<button class="btn secondary" data-go="new-paper">Добавить документ</button>' +
        '<button class="btn secondary" data-export>Календарь на телефон</button>' +
      "</div>" +
      '<p class="fine">Интервалы — для личного легкового в Беларуси: до 3 лет — 3 года, 3–10 лет — 2 года, старше 10 — каждый год. Такси чаще. Это не официальный сервис Белтехосмотра, даты сверяй на бланке допуска.</p>'
    );
  }

  function renderNewCar() {
    return (
      '<div class="top"><button class="ghost" data-go="home" aria-label="Назад">←</button><h1>Машина</h1></div>' +
      '<form class="form" data-save-car>' +
        '<label>Как звать<input name="name" required maxlength="40" placeholder="Октавия / рабочая"></label>' +
        '<label>Номер<input name="plate" maxlength="16" placeholder="1234 AB-7" autocomplete="off"></label>' +
        '<label>Год выпуска<input name="year" type="number" min="1980" max="' + yearNow() + '" placeholder="2016"></label>' +
        '<div><div class="hint" style="margin-bottom:8px">Для чего машина</div>' +
          '<div class="chips">' +
            '<button type="button" class="chip on" data-use="personal">Личная</button>' +
            '<button type="button" class="chip" data-use="taxi">Такси / перевозки</button>' +
          "</div></div>" +
        '<input type="hidden" name="use" value="personal">' +
        '<p class="hint" data-year-hint>Укажи год выпуска — подскажу типичный срок допуска.</p>' +
        '<label>Допуск действует до<input name="dopusk" type="date" required></label>' +
        '<label>Автогражданка до<input name="osago" type="date"></label>' +
        '<button class="btn" type="submit">Сохранить</button>' +
      "</form>"
    );
  }

  function renderNewPaper() {
    var opts = PERSON_DOCS.map(function (type) {
      return '<option value="' + type + '">' + escapeHtml(DOC_TYPES[type].label) + "</option>";
    }).join("");
    return (
      '<div class="top"><button class="ghost" data-go="home" aria-label="Назад">←</button><h1>Документ</h1></div>' +
      '<form class="form" data-save-paper>' +
        '<label>Тип<select name="type">' + opts + "</select></label>" +
        '<label>Действует до<input name="expires" type="date" required></label>' +
        '<label>Заметка<input name="note" maxlength="40" placeholder="категория B"></label>' +
        '<button class="btn" type="submit">Сохранить</button>' +
      "</form>"
    );
  }

  function renderCar(car) {
    if (!car) return renderHome();
    var docs = CAR_DOCS.map(function (type) {
      var doc = (car.docs || []).find(function (d) { return d.type === type; }) || { type: type, expires: "" };
      var days = daysUntil(doc.expires);
      return (
        '<div class="doc" data-doc-type="' + type + '">' +
          '<div class="line"><strong>' + escapeHtml(DOC_TYPES[type].label) + "</strong>" +
          (doc.expires ? '<span class="' + pillClass(days) + '">' + escapeHtml(daysLabel(days)) + "</span>" : "") +
          "</div>" +
          '<input type="date" value="' + escapeHtml(doc.expires || "") + '" data-car-doc="' + type + '">' +
        "</div>"
      );
    }).join("");
    return (
      '<div class="top"><button class="ghost" data-go="home" aria-label="Назад">←</button><h1>' + escapeHtml(car.name) + "</h1></div>" +
      '<p class="hint">' + escapeHtml((car.plate ? car.plate + " · " : "") + (car.year ? car.year + " г. · " : "") + dopuskHint(car.year, car.use)) + "</p>" +
      '<div class="section"><h2>Сроки</h2></div>' +
      '<div class="docs">' + docs + "</div>" +
      '<div class="section"><h2>Перед станцией</h2></div>' +
      '<div class="list">' +
        '<label class="check"><input type="checkbox"><div><span>Знак аварийной остановки</span><small>и светоотражающий жилет</small></div></label>' +
        '<label class="check"><input type="checkbox"><div><span>Аптечка не пустая</span><small>срок годности — в карточке выше</small></div></label>' +
        '<label class="check"><input type="checkbox"><div><span>Огнетушитель на месте</span><small>и не просрочен</small></div></label>' +
        '<label class="check"><input type="checkbox"><div><span>Права и техпаспорт</span><small>страховку на станцию больше не требуют</small></div></label>' +
      "</div>" +
      '<div class="actions">' +
        '<a class="btn" href="https://gto.by" target="_blank" rel="noopener noreferrer">Запись на Белтехосмотр</a>' +
        '<button class="btn secondary" data-renew="' + escapeHtml(car.id) + '">Продлить допуск от сегодня</button>' +
        '<button class="btn danger" data-delete-car="' + escapeHtml(car.id) + '">Удалить машину</button>' +
      "</div>"
    );
  }

  function renderPaper(doc) {
    if (!doc) return renderHome();
    return (
      '<div class="top"><button class="ghost" data-go="home" aria-label="Назад">←</button><h1>' + escapeHtml(DOC_TYPES[doc.type].label) + "</h1></div>" +
      '<form class="form" data-edit-paper="' + escapeHtml(doc.id) + '">' +
        '<label>Действует до<input name="expires" type="date" required value="' + escapeHtml(doc.expires || "") + '"></label>' +
        '<label>Заметка<input name="note" maxlength="40" value="' + escapeHtml(doc.note || "") + '"></label>' +
        '<button class="btn" type="submit">Сохранить</button>' +
        '<button class="btn danger" type="button" data-delete-paper="' + escapeHtml(doc.id) + '">Удалить</button>' +
      "</form>"
    );
  }

  function render() {
    var root = document.getElementById("app");
    var html = "";
    if (view.page === "new-car") html = renderNewCar();
    else if (view.page === "new-paper") html = renderNewPaper();
    else if (view.page === "car") html = renderCar(findCar(view.carId));
    else if (view.page === "paper") {
      html = renderPaper((state.papers || []).find(function (p) { return p.id === view.paperId; }));
    } else html = renderHome();
    root.innerHTML = html;
    wire();
    if (tg && tg.BackButton) {
      tg.BackButton[view.page === "home" ? "hide" : "show"]();
    }
  }

  function haptic() {
    if (tg && tg.HapticFeedback) tg.HapticFeedback.impactOccurred("light");
  }

  function icsEscape(text) {
    return String(text).replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
  }

  function buildIcs() {
    var lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Dopusk//BY",
      "CALSCALE:GREGORIAN"
    ];
    allDeadlines().forEach(function (item, i) {
      var day = item.expires.replace(/-/g, "");
      lines.push(
        "BEGIN:VEVENT",
        "UID:dopusk-" + i + "-" + day + "@local",
        "DTSTAMP:" + day + "T090000Z",
        "DTSTART;VALUE=DATE:" + day,
        "SUMMARY:" + icsEscape(item.title + " · " + item.subtitle),
        "DESCRIPTION:" + icsEscape("Напоминание из приложения Допуск. Сверь дату на документе."),
        "BEGIN:VALARM",
        "TRIGGER:-P30D",
        "ACTION:DISPLAY",
        "DESCRIPTION:" + icsEscape("Через 30 дней: " + item.title),
        "END:VALARM",
        "BEGIN:VALARM",
        "TRIGGER:-P7D",
        "ACTION:DISPLAY",
        "DESCRIPTION:" + icsEscape("Через 7 дней: " + item.title),
        "END:VALARM",
        "END:VEVENT"
      );
    });
    lines.push("END:VCALENDAR");
    return lines.join("\r\n");
  }

  function downloadIcs() {
    var items = allDeadlines();
    if (!items.length) {
      alert("Сначала добавь хотя бы один срок.");
      return;
    }
    var blob = new Blob([buildIcs()], { type: "text/calendar;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "dopusk.ics";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 500);
  }

  function wire() {
    document.querySelectorAll("[data-go]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        haptic();
        view = { page: btn.getAttribute("data-go") };
        render();
      });
    });
    document.querySelectorAll("[data-open-car]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        view = { page: "car", carId: btn.getAttribute("data-open-car") };
        render();
      });
    });
    document.querySelectorAll("[data-open-paper]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        view = { page: "paper", paperId: btn.getAttribute("data-open-paper") };
        render();
      });
    });
    var clearSample = document.querySelector("[data-clear-sample]");
    if (clearSample) {
      clearSample.addEventListener("click", function () {
        state = emptyState();
        persist(render);
      });
    }
    var exportBtn = document.querySelector("[data-export]");
    if (exportBtn) exportBtn.addEventListener("click", downloadIcs);

    document.querySelectorAll("[data-use]").forEach(function (chip) {
      chip.addEventListener("click", function () {
        document.querySelectorAll("[data-use]").forEach(function (c) { c.classList.remove("on"); });
        chip.classList.add("on");
        var form = chip.closest("form");
        form.querySelector('[name="use"]').value = chip.getAttribute("data-use");
        updateYearHint(form);
      });
    });
    var carForm = document.querySelector("[data-save-car]");
    if (carForm) {
      var yearInput = carForm.querySelector('[name="year"]');
      yearInput.addEventListener("input", function () { updateYearHint(carForm); });
      carForm.addEventListener("submit", function (e) {
        e.preventDefault();
        var data = new FormData(carForm);
        var name = String(data.get("name") || "").trim();
        if (!name) return;
        if (state.sample) state = emptyState();
        var year = Number(data.get("year")) || null;
        var use = data.get("use") === "taxi" ? "taxi" : "personal";
        var car = {
          id: uid(),
          name: name.slice(0, 40),
          plate: String(data.get("plate") || "").trim().slice(0, 16),
          year: year,
          use: use,
          docs: [
            { id: uid(), type: "dopusk", expires: data.get("dopusk") },
            { id: uid(), type: "osago", expires: data.get("osago") || "" },
            { id: uid(), type: "extinguisher", expires: "" },
            { id: uid(), type: "firstaid", expires: "" }
          ]
        };
        state.cars.push(car);
        persist(function () {
          view = { page: "car", carId: car.id };
          render();
        });
      });
    }
    var paperForm = document.querySelector("[data-save-paper]");
    if (paperForm) {
      paperForm.addEventListener("submit", function (e) {
        e.preventDefault();
        var data = new FormData(paperForm);
        if (state.sample) {
          state.sample = false;
          state.cars = state.cars.filter(function (c) { return c.id !== SAMPLE_ID; });
        }
        var type = String(data.get("type"));
        if (!PERSON_DOCS.includes(type)) type = "license";
        state.papers.push({
          id: uid(),
          type: type,
          expires: data.get("expires"),
          note: String(data.get("note") || "").trim().slice(0, 40)
        });
        persist(goHome);
      });
    }
    var editPaper = document.querySelector("[data-edit-paper]");
    if (editPaper) {
      editPaper.addEventListener("submit", function (e) {
        e.preventDefault();
        var id = editPaper.getAttribute("data-edit-paper");
        var doc = state.papers.find(function (p) { return p.id === id; });
        if (!doc) return;
        var data = new FormData(editPaper);
        doc.expires = data.get("expires");
        doc.note = String(data.get("note") || "").trim().slice(0, 40);
        persist(goHome);
      });
    }
    document.querySelectorAll("[data-car-doc]").forEach(function (input) {
      input.addEventListener("change", function () {
        var car = findCar(view.carId);
        if (!car) return;
        var type = input.getAttribute("data-car-doc");
        var doc = car.docs.find(function (d) { return d.type === type; });
        if (!doc) {
          doc = { id: uid(), type: type, expires: "" };
          car.docs.push(doc);
        }
        doc.expires = input.value;
        persist(render);
      });
    });
    var renew = document.querySelector("[data-renew]");
    if (renew) {
      renew.addEventListener("click", function () {
        var car = findCar(renew.getAttribute("data-renew"));
        if (!car) return;
        var months = dopuskMonths(car.year, car.use);
        var doc = car.docs.find(function (d) { return d.type === "dopusk"; });
        if (!doc) {
          doc = { id: uid(), type: "dopusk", expires: "" };
          car.docs.push(doc);
        }
        doc.expires = addMonths(todayISO(), months);
        persist(render);
      });
    }
    var delCar = document.querySelector("[data-delete-car]");
    if (delCar) {
      delCar.addEventListener("click", function () {
        if (!confirm("Удалить эту машину и её сроки?")) return;
        state.cars = state.cars.filter(function (c) { return c.id !== delCar.getAttribute("data-delete-car"); });
        persist(goHome);
      });
    }
    var delPaper = document.querySelector("[data-delete-paper]");
    if (delPaper) {
      delPaper.addEventListener("click", function () {
        state.papers = state.papers.filter(function (p) { return p.id !== delPaper.getAttribute("data-delete-paper"); });
        persist(goHome);
      });
    }
  }

  function updateYearHint(form) {
    var year = Number(form.querySelector('[name="year"]').value);
    var use = form.querySelector('[name="use"]').value;
    form.querySelector("[data-year-hint]").textContent = dopuskHint(year || null, use);
  }

  function attachTelegram() {
    tg = window.Telegram && window.Telegram.WebApp;
    if (!tg) return;
    if (tg.ready) tg.ready();
    if (tg.expand) tg.expand();
    if (tg.setHeaderColor) tg.setHeaderColor("secondary_bg_color");
    if (tg.BackButton && tg.BackButton.onClick) tg.BackButton.onClick(goHome);
    var tp = tg.themeParams || {};
    var rootStyle = document.documentElement.style;
    if (tp.bg_color) rootStyle.setProperty("--tg-bg", tp.bg_color);
    if (tp.text_color) rootStyle.setProperty("--tg-text", tp.text_color);
    if (tp.hint_color) rootStyle.setProperty("--tg-hint", tp.hint_color);
    if (tp.button_color) rootStyle.setProperty("--tg-button", tp.button_color);
    if (tp.button_text_color) rootStyle.setProperty("--tg-button-text", tp.button_text_color);
  }

  var started = false;
  function start() {
    if (started) return;
    started = true;
    attachTelegram();
    load();
  }

  var bootScript = document.createElement("script");
  bootScript.src = "https://telegram.org/js/telegram-web-app.js";
  bootScript.onload = start;
  bootScript.onerror = start;
  document.head.appendChild(bootScript);
  setTimeout(start, 800);
})();
