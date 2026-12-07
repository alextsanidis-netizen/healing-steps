// Healing Steps → Google Calendar
// Επικόλλησε όλο αυτό τον κώδικα στο script.google.com και κάνε «Ανάπτυξη → Νέα ανάπτυξη → Εφαρμογή ιστού».
// Το κλειδί παρακάτω το ξέρει μόνο η εφαρμογή σου — μην το δημοσιεύσεις.
const TOKEN = '__TOKEN__';

function doGet() { return out_({ ok: true, app: 'healing-steps' }); }

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (x) { return out_({ ok: false, error: 'bad_json' }); }
  if (!req || req.token !== TOKEN) return out_({ ok: false, error: 'bad_token' });
  const cal = CalendarApp.getDefaultCalendar();
  if (req.ping) return out_({ ok: true, ping: true, cal: cal.getName() });
  const res = (req.ops || []).slice(0, 60).map(function (op) {
    try { return run_(cal, op); } catch (x) { return { id: op.id, ok: false, error: String(x && x.message || x) }; }
  });
  return out_({ ok: true, res: res });
}

function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

// βρίσκει το ραντεβού: σε επαναλαμβανόμενα, την εμφάνιση που είναι τώρα στην ώρα «cur»
function find_(cal, uid, cur) {
  const base = String(uid || '').replace(/@google\.com$/, '');
  if (cur) {
    const t = new Date(Number(cur));
    const evs = cal.getEvents(new Date(t.getTime() - 60000), new Date(t.getTime() + 60000));
    for (let i = 0; i < evs.length; i++) {
      const id = evs[i].getId();
      if ((id === uid || id === base || id === base + '@google.com') && Math.abs(evs[i].getStartTime().getTime() - t.getTime()) < 60000) return evs[i];
    }
  }
  try { const ev = cal.getEventById(uid) || cal.getEventById(base + '@google.com'); if (ev && !ev.isRecurringEvent()) return ev; } catch (x) {}
  return null;
}

function run_(cal, op) {
  if (op.act === 'create') {
    const ev = cal.createEvent(op.title || 'Ραντεβού', new Date(op.start), new Date(op.end), { location: op.loc || '', description: op.desc || '' });
    return { id: op.id, ok: true, uid: ev.getId() };
  }
  const ev = find_(cal, op.uid, op.cur);
  if (!ev) return { id: op.id, ok: op.act === 'delete', gone: true };
  if (op.act === 'delete') { ev.deleteEvent(); return { id: op.id, ok: true }; }
  ev.setTime(new Date(op.start), new Date(op.end));
  if (op.title) ev.setTitle(op.title);
  if (op.loc != null && op.loc !== '') ev.setLocation(op.loc);
  return { id: op.id, ok: true, uid: ev.getId() };
}
