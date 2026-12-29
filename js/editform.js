/* edit, delete and link people already in the tree */
import { api } from './api.js';
import { P, BY, listRel } from './view.js';

const dlg = document.getElementById('editor');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const year = v => v.trim() === '' ? null : Number(v);
const radio = (name, value, label, on) => `<label class="chk"><input type="radio" name="${name}" value="${value}"${on ? ' checked' : ''}> ${label}</label>`;
let busy = false;
dlg.addEventListener('cancel', e => { if (busy) e.preventDefault(); });

/* one dialog shell for all three. save() returns the message to show afterwards. */
function open(title, body, button, save, done) {
  dlg.innerHTML = `<form novalidate>
    <div class="dhead"><h2 id="edTitle">${title}</h2><button class="dclose" type="button" data-close aria-label="Close">×</button></div>
    <div class="dbody">${body}<p class="err" id="eErr" role="alert"></p></div>
    <div class="dfoot"><button class="btn ghost" type="button" data-close>Cancel</button>${button}</div></form>`;
  const form = dlg.querySelector('form');
  form.querySelectorAll('[data-close]').forEach(x => { x.onclick = () => { if (!busy) dlg.close(); }; });
  form.onsubmit = async e => {
    e.preventDefault();
    if (busy || !save) return;
    const err = form.querySelector('#eErr'), buttons = form.querySelectorAll('.dfoot button');
    err.textContent = '';
    busy = true;
    buttons.forEach(x => { x.disabled = true; });
    try {
      const message = await save(form);
      dlg.close();
      await done(message);
    } catch (x) { err.textContent = x.message; err.scrollIntoView({ block: 'nearest' }); }
    finally { busy = false; buttons.forEach(x => { x.disabled = false; }); }
  };
  dlg.showModal();
  return form;
}

export function openEdit(p, done) {
  const body = `<div class="fld"><label for="eName">Full name</label><input id="eName" type="text" maxlength="120" autocomplete="off" value="${esc(p.name)}"></div>
    <div class="fld"><span class="lbl">Gender</span>${radio('g', 'm', 'Male', p.g === 'm')}${radio('g', 'f', 'Female', p.g === 'f')}</div>
    <div class="fld"><label for="eBorn">Year of birth (optional)</label><input id="eBorn" type="number" inputmode="numeric" value="${p.born ?? ''}"></div>
    <div class="fld"><span class="lbl">Living or passed away</span>${radio('st', 'live', 'Living', !p.deceased)}${radio('st', 'gone', 'Passed away', p.deceased)}</div>
    <div class="fld" id="eDiedWrap"${p.deceased ? '' : ' hidden'}><label for="eDied">Year of death (optional)</label><input id="eDied" type="number" inputmode="numeric" value="${p.died ?? ''}"></div>
    <div class="fld"><label for="eBio">Bio (optional)</label><textarea id="eBio" maxlength="4000">${esc(p.bio)}</textarea></div>`;
  const form = open('Edit details', body, '<button class="btn primary" type="submit">Save</button>', async f => {
    const $ = s => f.querySelector(s), picked = n => $(`input[name=${n}]:checked`)?.value;
    if (!$('#eName').value.trim()) throw new Error('Enter a name.');
    if ($('#eBorn').validity.badInput || $('#eDied').validity.badInput) throw new Error('Enter the year as four digits, or leave it empty.');
    const deceased = picked('st') === 'gone';
    await api('/tree/person/edit', { id: p.id, name: $('#eName').value, g: picked('g'), born: year($('#eBorn').value),
      deceased, died: deceased ? year($('#eDied').value) : null, bio: $('#eBio').value });
    return 'Changes saved.';
  }, done);
  form.onchange = () => { form.querySelector('#eDiedWrap').hidden = form.querySelector('input[name=st]:checked').value !== 'gone'; };
}

export function openDelete(p, done) {
  const kids = P.filter(c => c.parents.includes(p.id) || c.birth?.includes(p.id));
  if (kids.length) return open('Delete ' + esc(p.name), `<p>${esc(p.name)} can’t be deleted because they have children: ${kids.map(c => esc(c.name)).join(', ')}.</p>`, '', null, done);
  open('Delete ' + esc(p.name), `<p>Delete ${esc(p.name)} from the tree? This can’t be undone.</p>`,
    '<button class="btn danger" type="submit">Delete</button>', async () => {
      await api('/tree/person/delete', { id: p.id });
      return p.name + ' deleted.';
    }, done);
}

export function openLink(to, done) {
  const partners = x => [...x.spouses, ...(x.ex || [])];
  const up = x => [...x.parents, ...(x.birth || [])];
  /* a short list of likely people. The Worker makes the real checks. */
  const fits = {
    spouse: o => o.g !== to.g && !to.spouses.includes(o.id) && !up(to).includes(o.id) && !up(o).includes(to.id) && !up(o).some(i => up(to).includes(i)),
    child: o => {
      if (up(o).includes(to.id) || up(to).includes(o.id) || partners(to).includes(o.id) || o.parents.length >= 2) return false;
      const other = BY[o.parents[0]];
      return !other || (other.g !== to.g && partners(to).includes(other.id));
    },
    parent: o => {
      if (up(to).includes(o.id) || up(o).includes(to.id) || partners(to).includes(o.id)) return false;
      const other = BY[to.parents[0]];
      return !other || (other.g !== o.g && partners(other).includes(o.id));
    }
  };
  const body = `<p class="linknote">For ${esc(to.name)}</p>
    <div class="fld"><span class="lbl">Link as</span>${radio('rel', 'spouse', 'Husband or wife', true)}${radio('rel', 'child', 'Son or daughter', false)}${to.parents.length < 2 ? radio('rel', 'parent', 'Parent', false) : ''}</div>
    <div class="fld"><label for="lFind">Search by name</label><input id="lFind" type="search" autocomplete="off"></div>
    <p class="linknote" id="lHint"></p><div class="fld" id="lList"></div>`;
  let rel = 'spouse';
  const chosen = new Set();
  const form = open('Link someone already in the tree', body, '<button class="btn primary" type="submit">Link</button>', async () => {
    if (!chosen.size) throw new Error('Choose who to link.');
    await api('/tree/link', { relation: rel, to: to.id, ids: [...chosen] });
    return chosen.size > 1 ? chosen.size + ' people linked.' : BY[[...chosen][0]].name + ' linked.';
  }, done);
  const $ = s => form.querySelector(s);
  const draw = () => {
    const q = $('#lFind').value.trim().toLowerCase(), many = rel === 'child';
    const list = P.filter(o => o.id !== to.id && fits[rel](o) && o.name.toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name));
    $('#lHint').textContent = (many ? 'You can tick more than one.' : 'Choose one person.') + ' Check the names before you tap Link.';
    $('#lList').innerHTML = list.map(o => `<label class="chk"><input type="${many ? 'checkbox' : 'radio'}" name="who" value="${o.id}"${chosen.has(o.id) ? ' checked' : ''}><span>${esc(o.name)}<br><small>${esc(listRel(o))}</small></span></label>`).join('') || '<p class="linknote">No one can be linked this way.</p>';
  };
  form.oninput = e => {
    const x = e.target;
    if (x.name === 'rel') { rel = x.value; chosen.clear(); draw(); }
    else if (x.name === 'who') { if (rel !== 'child') chosen.clear(); x.checked ? chosen.add(x.value) : chosen.delete(x.value); }
    else if (x.id === 'lFind') draw();
  };
  draw();
}
