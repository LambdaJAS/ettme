// The settings page: edits a draft, shows it, and sends it back on Apply.
(function () {
  const vscode = acquireVsCodeApi();
  const byId = (id) => document.getElementById(id);
  const copy = (value) => JSON.parse(JSON.stringify(value));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  let saved, draft, defaults, styles;
  let custom = false; // whether the two colour pickers are showing

  // Named after inks and paints, and muted enough to read on light and dark themes.
  const COLORS = [
    ['Style color', ''],
    ['Ink', '#4a78b5'],
    ['Moss', '#5a8f69'],
    ['Ochre', '#b58407'],
    ['Brick', '#c25b46'],
    ['Plum', '#94648c'],
    ['Slate', '#7a818c'],
  ];
  const SEGMENTS = {
    highlightBar: [['None', 0], ['Thin', 2], ['Medium', 3], ['Thick', 6]],
    fade: [['Off', 0], ['Light', 35], ['Medium', 65], ['Strong', 80]],
  };
  const preset = () => COLORS.find(([, color]) => draft.accentColor === color && draft.highlightColor === color);

  /** Builds an element. What the user typed is only ever set as text. */
  function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter(Boolean));
    return node;
  }

  function drawStyles() {
    byId('styles').replaceChildren(
      ...Object.entries(styles).map(([name, style]) => {
        const radio = el('input', { type: 'radio', name: 'style', value: name, onchange: () => change(() => (draft.cardStyle = name)) });
        const tile = el(
          'label',
          { className: 'style' },
          el('div', { className: 'editor mini' }),
          el('span', { className: 'caption' }, radio, el('b', { textContent: style.label })),
          el('span', { className: 'muted', textContent: style.tagline })
        );
        tile.dataset.style = name;
        return tile;
      })
    );
  }

  function option(className, label, onclick) {
    return el('button', { className, onclick }, el('span', { textContent: label }));
  }

  function drawChoices() {
    const colors = COLORS.map(([name, color]) => {
      const chip = option('choice', name, () => {
        custom = false;
        change(() => (draft.accentColor = draft.highlightColor = color));
      });
      chip.dataset.name = name;
      const dot = el('i', { className: color ? 'dot' : 'dot auto' });
      if (color) dot.style.background = color;
      chip.prepend(dot);
      return chip;
    });
    const own = option('choice', 'Custom…', () => change(() => (custom = true)));
    own.dataset.name = 'custom';
    byId('colors').replaceChildren(...colors, own);
    for (const box of document.querySelectorAll('.segmented')) {
      const key = box.dataset.key;
      box.replaceChildren(
        ...SEGMENTS[key].map(([label, value]) => {
          const button = option('segment', label, () => change(() => (draft[key] = value)));
          button.dataset.value = value;
          return button;
        })
      );
    }
  }

  /** Rebuilt only when levels are added or removed, so typing keeps its focus. */
  function drawLevels() {
    byId('levels').replaceChildren(
      ...draft.levels.map((level) => {
        const field = (key, tag, placeholder, maxLength) =>
          el(tag, {
            className: key,
            value: level[key],
            placeholder,
            maxLength,
            ariaLabel: placeholder,
            oninput: (event) => change(() => (level[key] = event.target.value)),
          });
        const radio = el('input', { type: 'radio', name: 'default', onchange: () => change(() => (draft.defaultLevel = level.id)) });
        const remove = el('button', {
          className: 'link',
          textContent: 'Remove',
          disabled: draft.levels.length === 1,
          onclick: () => {
            draft.levels = draft.levels.filter((l) => l !== level);
            if (draft.defaultLevel === level.id) draft.defaultLevel = draft.levels[0].id;
            drawLevels();
            change();
          },
        });
        const row = el(
          'div',
          { className: 'level' },
          el('div', {}, field('name', 'input', 'Name', 40), field('summary', 'input', 'Short summary', 80)),
          field('instructions', 'textarea', 'What the agent should write on each step', 2000),
          el('div', { className: 'actions' }, el('label', {}, radio, ' Default'), remove)
        );
        row.dataset.level = level.id;
        return row;
      })
    );
  }

  function update() {
    for (const tile of document.querySelectorAll('.style')) {
      const selected = tile.dataset.style === draft.cardStyle;
      tile.classList.toggle('selected', selected);
      tile.querySelector('input').checked = selected;
    }
    const chosen = custom || !preset() ? 'custom' : preset()[0];
    const mark = (button, on) => {
      button.classList.toggle('selected', on);
      button.ariaPressed = String(on);
    };
    for (const chip of document.querySelectorAll('.choice')) mark(chip, chip.dataset.name === chosen);
    for (const part of document.querySelectorAll('.custom')) part.hidden = chosen !== 'custom';
    for (const id of ['accentColor', 'highlightColor']) byId(id).value = draft[id] || styles[draft.cardStyle].accent;
    for (const box of document.querySelectorAll('.segmented')) {
      for (const button of box.children) mark(button, Number(button.dataset.value) === draft[box.dataset.key]);
    }
    for (const row of document.querySelectorAll('.level')) {
      row.querySelector('input[type=radio]').checked = row.dataset.level === draft.defaultLevel;
    }
    const changed = !same(draft, saved);
    const incomplete = draft.levels.some((level) => !level.name.trim() || !level.instructions.trim());
    byId('apply').disabled = incomplete;
    byId('bar').classList.toggle('open', changed);
    byId('status').textContent = incomplete ? 'Every level needs a name and instructions.' : 'Unapplied changes';
    vscode.postMessage({ type: 'preview', settings: draft });
  }

  function change(edit) {
    edit?.();
    update();
  }

  function replace(settings) {
    draft = copy(settings);
    drawLevels();
    update();
  }

  for (const id of ['accentColor', 'highlightColor']) {
    byId(id).oninput = (event) => change(() => (draft[id] = event.target.value));
  }
  byId('add').onclick = () => {
    draft.levels.push({ id: `level-${Date.now().toString(36)}`, name: '', summary: '', instructions: '' });
    drawLevels();
    change();
    byId('levels').lastElementChild.querySelector('input').focus();
  };
  byId('apply').onclick = () => vscode.postMessage({ type: 'apply', settings: draft });
  byId('discard').onclick = () => ((custom = false), replace(saved));
  byId('reset').onclick = () => ((custom = false), replace(defaults));

  window.addEventListener('message', ({ data }) => {
    if (data.type === 'init') {
      ({ defaults, styles } = data);
      saved = data.settings;
      drawStyles();
      drawChoices();
      replace(saved);
    } else if (data.type === 'applied') {
      saved = data.settings;
      replace(saved);
    } else if (data.type === 'saved' && draft) {
      // A change made elsewhere must not wipe what is being edited.
      const editing = !same(draft, saved);
      saved = data.settings;
      if (!editing || same(draft, saved)) replace(saved);
      else update();
    } else if (data.type === 'preview') {
      // Built by the extension from sample text alone.
      for (const tile of document.querySelectorAll('.style')) tile.querySelector('.editor').innerHTML = data.previews[tile.dataset.style];
      byId('preview').innerHTML = data.previews[draft.cardStyle];
    }
  });
  vscode.postMessage({ type: 'ready' });
})();
