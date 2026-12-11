(() => {
  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function card(column, id, title) {
    const section = element('section', 'card demo-card');
    const header = element('header', 'card-head');
    const heading = element('h2', '', title);
    heading.id = 'demo-' + id;
    header.append(heading, element('span', 'demo-badge', 'DEMO DATA'));
    const list = element('ul', 'demo-list');
    list.tabIndex = 0;
    list.setAttribute('aria-labelledby', heading.id);
    section.append(header, list);
    column.append(section);
    return list;
  }

  function row(list, label, detail, meta, unread = false) {
    const item = element('li', 'demo-row');
    const heading = element('div', 'demo-row-heading');
    if (unread) {
      const dot = element('span', 'dot demo-unread');
      dot.setAttribute('aria-hidden', 'true');
      heading.append(dot, element('span', 'sr-only', 'Unread: '));
    }
    heading.append(element('strong', '', label));
    item.append(heading);
    if (meta) item.append(element('small', 'demo-meta', meta));
    if (detail) item.append(element('span', 'demo-detail', detail));
    list.append(item);
  }

  function formatDay(date, timeZone = 'UTC') {
    return date.toLocaleDateString('en-US', {weekday:'short', month:'short', day:'numeric', timeZone});
  }

  function eventTime({start, end, allDay}, timeZone) {
    const date = new Date(start);
    if (allDay) return formatDay(date) + ' · All day';
    const options = {hour:'numeric', minute:'2-digit', timeZone};
    const time = date.toLocaleTimeString('en-US', options);
    const endTime = new Date(end).toLocaleTimeString('en-US', {...options, timeZoneName:'short'});
    return formatDay(date, timeZone) + ' · ' + time + '–' + endTime;
  }

  async function showDemo() {
    const data = await window.nova?.demo?.().catch(() => null);
    if (data?.demo !== true) return;

    const dashboard = document.querySelector('main.dashboard');
    const left = element('div', 'stack demo-left');
    const right = element('div', 'stack demo-right');
    dashboard.classList.add('demo-dashboard');
    dashboard.prepend(left);
    dashboard.append(right);
    document.body.classList.add('demo-mode');
    document.querySelector('.services').append(element('span', 'pill demo-pill', 'Demo'));

    if (data.emails) {
      const inbox = card(left, 'inbox', 'Inbox');
      for (const email of data.emails.emails) {
        row(inbox, email.subject, email.snippet, email.from, email.unread);
      }
      for (const email of data.emails.emails.filter(email => email.unread).slice(0, 3)) {
        window.novaNotify?.('demo-inbox-' + email.id, 'Demo inbox · ' + email.subject, email.from, {quiet:true});
      }
    }
    if (data.calendar) {
      const calendar = card(left, 'calendar', 'Calendar');
      let timeZone = data.calendar.timeZone;
      try {
        timeZone = new Intl.DateTimeFormat('en-US', {timeZone}).resolvedOptions().timeZone;
      } catch {
        timeZone = 'UTC';
      }
      for (const event of data.calendar.events) {
        row(calendar, event.title, event.location, eventTime(event, timeZone));
      }
    }
    if (data.weather) {
      const {location, unit, current, forecast} = data.weather;
      const weather = card(right, 'weather', 'Weather');
      row(weather, location, `${current.temperature}${unit} · ${current.condition}`);
      for (const {date, condition, high, low} of forecast) {
        row(weather, formatDay(new Date(date)), `${condition} · ${high}${unit} / ${low}${unit}`);
      }
    }
    if (data.smarthome) {
      const {lights, thermostat, locks, cameras} = data.smarthome;
      const home = card(right, 'smarthome', 'Smart Home');
      const {current, target, unit, mode} = thermostat;
      row(home, 'Thermostat', `${current}${unit} · Target ${target}${unit} · ${mode}`);
      for (const {room, on, brightness} of lights) row(home, room, on ? `Lights on · ${brightness}%` : 'Lights off');
      for (const {name, locked} of locks) row(home, name, locked ? 'Locked' : 'Unlocked');
      for (const {name, online} of cameras) row(home, name, online ? 'Online' : 'Offline');
    }
    if (data.car) {
      const {name, location, batteryPercent, rangeMiles, locked, charging, tirePressurePsi} = data.car;
      const car = card(right, 'car', name);
      row(car, location, [locked ? 'Locked' : 'Unlocked', charging ? 'Charging' : 'Not charging'].join(' · '));
      row(car, 'Battery & range', `${batteryPercent}% · ${rangeMiles} mi`);
      const {frontLeft, frontRight, rearLeft, rearRight} = tirePressurePsi;
      row(car, 'Tire pressure', `Front ${frontLeft} / ${frontRight} psi · Rear ${rearLeft} / ${rearRight} psi`);
    }
  }

  showDemo();
})();
