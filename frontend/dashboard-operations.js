// i honestly can't say which .js file caused the most pain MANNNNNNN this entire part was horrible
// good learning, but horrible 
const metricNames = {
  temperature_2m: 'Air temperature',
  apparent_temperature: 'Apparent temperature',
  relative_humidity_2m: 'Humidity',
  wind_speed_10m: 'Wind speed',
  wind_gusts_10m: 'Wind gusts',
  precipitation: 'Hourly precipitation',
  visibility: 'Hourly visibility',
  us_aqi: 'U.S. AQI',
  pm2_5: 'PM2.5',
  pm10: 'PM10',
  ozone: 'Ozone',
};
const taskStatuses = { OPEN: 'Open', IN_PROGRESS: 'In progress', COMPLETED: 'Completed' };
const taskForm = document.getElementById('task-form');

function clearOperations() {
  document.getElementById('risk-result').hidden = true;
  document.getElementById('rules-wrap').hidden = true;
  document.getElementById('rules-list').replaceChildren();
  document.getElementById('tasks-list').replaceChildren();
  taskForm.reset();
  taskForm.querySelector('button').disabled = false;
  setStatus('task-write-status');
}

function loadRisk(view) {
  document.getElementById('risk-result').hidden = true;
  return loadSection(view, sitePath(view, '/risk'), 'risk-status', 'Evaluating risk…', ({ assessment }) => {
    const severity = document.getElementById('risk-severity');
    severity.textContent = assessment.severity;
    severity.className = assessment.severity.toLowerCase();
    document.getElementById('risk-explanation').textContent = assessment.explanation;
    document.getElementById('risk-result').hidden = false;
  });
}

function loadThresholds(view) {
  return loadSection(view, sitePath(view, '/rules'), 'rules-status', 'Loading thresholds…', ({ rules }) => {
    document.getElementById('rules-wrap').hidden = !rules.length;
    const rows = document.getElementById('rules-list');
    rows.replaceChildren();
    if (!rules.length) setStatus('rules-status', 'No thresholds are configured for this site.');

    for (const rule of rules) {
      const label = metricNames[rule.metric] ?? rule.metric;
      const row = document.createElement('tr');
      row.append(
        textElement('td', `${label} (${rule.unit})`),
        textElement('td', rule.comparison === 'gte' ? 'At or above (≥)' : 'At or below (≤)'),
        textElement('td', rule.severity),
      );
      const cell = document.createElement('td');
      const form = document.createElement('form');
      const input = document.createElement('input');
      input.type = 'number';
      input.step = 'any';
      input.required = true;
      input.value = rule.threshold;
      input.setAttribute('aria-label', `${label} ${rule.severity} threshold in ${rule.unit}`);
      const button = textElement('button', 'Update');
      form.append(input, button);
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        updateThreshold(view, rule, input, button);
      });
      cell.append(form);
      row.append(cell);
      rows.append(row);
    }
  });
}

async function updateThreshold(view, rule, input, button) {
  button.disabled = true;
  setStatus('rules-status', 'Saving threshold…');
  try {
    const result = await request(sitePath(view, '/rules/' + encodeURIComponent(rule.id)), {
      method: 'PATCH', body: { threshold: input.valueAsNumber },
    });
    if (activeSite !== view) return;
    input.value = result.rule.threshold;
    setStatus('rules-status', 'Threshold updated.');
    await loadRisk(view);
  } catch (error) {
    if (activeSite === view) setStatus('rules-status', error.message, true);
  } finally {
    button.disabled = false;
  }
}

function taskItem(view, task) {
  const item = document.createElement('li');
  const label = textElement('label', task.title + ' ');
  const status = document.createElement('select');
  status.setAttribute('aria-label', 'Status for ' + task.title);
  for (const [value, name] of Object.entries(taskStatuses)) status.add(new Option(name, value));
  status.value = task.status;
  status.addEventListener('change', () => updateTask(view, task, status));
  label.append(status);
  item.append(label);
  return item;
}

function loadTasks(view) {
  return loadSection(view, sitePath(view, '/tasks'), 'tasks-status', 'Loading mitigation tasks…', ({ tasks }) => {
    document.getElementById('tasks-list').replaceChildren(...tasks.map((task) => taskItem(view, task)));
    if (!tasks.length) setStatus('tasks-status', 'No mitigation tasks yet.');
  });
}

async function createTask(event) {
  event.preventDefault();
  const view = activeSite;
  if (!view) return;
  const title = taskForm.elements.title.value.trim();
  if (!title) {
    setStatus('task-write-status', 'Enter a task title.', true);
    return;
  }
  const button = taskForm.querySelector('button');
  button.disabled = true;
  setStatus('task-write-status', 'Adding task…');
  try {
    await request(sitePath(view, '/tasks'), { method: 'POST', body: { title } });
    if (activeSite !== view) return;
    taskForm.reset();
    setStatus('task-write-status', 'Task added.');
    await loadTasks(view);
  } catch (error) {
    if (activeSite === view) setStatus('task-write-status', error.message, true);
  } finally {
    if (activeSite === view) button.disabled = false;
  }
}

async function updateTask(view, task, status) {
  status.disabled = true;
  setStatus('task-write-status', 'Updating task…');
  try {
    const result = await request(sitePath(view, '/tasks/' + encodeURIComponent(task.id)), {
      method: 'PATCH', body: { status: status.value },
    });
    if (activeSite !== view) return;
    task.status = result.task.status;
    status.value = task.status;
    setStatus('task-write-status', 'Task status updated.');
  } catch (error) {
    if (activeSite !== view) return;
    status.value = task.status;
    setStatus('task-write-status', error.message, true);
  } finally {
    status.disabled = false;
  }
}
