// A drawing of the editor, with sample code and a sample card, for the settings page.
import { Settings } from './settings';
import { FILL, STYLES, Style, layout, toHtml } from './styles';

const CODE = [
  ['export async function ', 'login', '(req, res) {'],
  ['  const user = await ', 'findUser', '(req.body.email);'],
  ['  if (!user || !', 'verify', '(req.body.password, user)) {'],
  ['    return res.', 'status', '(401).end();'],
  ['  }', '', ''],
  ['  req.session.userId = user.id;', '', ''],
  ['  res.', 'redirect', '("/home");'],
];

export function preview(style: Style, settings: Settings): string {
  const own = settings.highlightColor || STYLES[style].highlight;
  const bar = `border-left:${settings.highlightBar}px solid ${own};background:${own}${FILL}`;
  const faded = `opacity:${(100 - settings.fade) / 100}`;
  const lines = CODE.map(([before, name, after], i) => {
    const current = i >= 2 && i <= 4;
    return `<div class="line" style="${current ? bar : faded}"><span class="number">${i + 1}</span>${before}<span class="fn">${name}</span>${after}</div>`;
  });
  const card = toHtml(
    layout(
      style,
      {
        title: 'Rejecting bad logins',
        file: 'src/login.ts',
        lines: '3–5',
        explanation: '<ul><li>Looks the user up, then checks the password.</li><li>Either failure gets the same <code>401</code>.</li></ul>',
        takeaway: 'Never reveal which part was wrong.',
        position: 2,
        total: 4,
        next: 'Starting the session',
        previous: 'Finding the user',
      },
      settings.accentColor
    )
  );
  lines.splice(5, 0, `<div class="card">${card}</div>`);
  return lines.join('');
}
