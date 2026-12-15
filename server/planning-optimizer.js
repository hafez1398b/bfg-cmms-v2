'use strict';

const CLOSED = new Set(['completed','done','closed','cancelled','cancel','skipped']);
const PRIORITY = {low:0,normal:1,high:2,critical:3};
const dayMs = 86400000;
const tomorrow = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * dayMs).toISOString().slice(0,10);
const key = (owner,date) => JSON.stringify([owner,date]);

function optimize(items, { capacity, from, to }) {
  const days = new Map();
  for (const item of items) {
    if (!item.ownerId || !item.date || item.kind === 'manual' || CLOSED.has(item.status) || item.date < from || item.date >= to) continue;
    // An issued PM whose work order was scheduled on another day is just a deadline on this day.
    if (item.kind === 'pm_occurrence' && ['work_order_generated','in_progress'].includes(item.status) && item.linkedWork) continue;
    const groupKey = key(item.ownerId,item.date);
    const group = days.get(groupKey) || {items:[],minutes:0,unknown:0};
    group.items.push(item);
    if (Number.isFinite(item.minutes) && item.minutes > 0) group.minutes += item.minutes;
    else group.unknown++;
    days.set(groupKey,group);
  }

  const conflicts = [], moves = [];
  for (const [groupKey,group] of [...days].sort(([a],[b])=>a.localeCompare(b))) {
    const [ownerId,date] = JSON.parse(groupKey);
    if (group.minutes <= capacity && !group.unknown) continue;
    const conflict = { ownerName:group.items[0].ownerName, date, minutes:group.minutes, unknown:group.unknown, remaining:Math.max(0,group.minutes-capacity) };
    conflicts.push(conflict);
    if (group.unknown || !conflict.remaining) continue;
    const candidates = group.items.filter(item => item.canSchedule && item.kind==='work_order' && item.priority!=='critical')
      .sort((a,b)=>(PRIORITY[a.priority]??1)-(PRIORITY[b.priority]??1) || b.minutes-a.minutes || a.id.localeCompare(b.id));
    for (const item of candidates) {
      const dates=[];
      for(let distance=1;distance<7;distance++){
        dates.push(tomorrow(date,distance),tomorrow(date,-distance));
      }
      const destination=dates.find(candidate=>{
        if(candidate<from||candidate>=to||(item.deadlineDate&&candidate>item.deadlineDate))return false;
        const target=days.get(key(ownerId,candidate));
        return !target?.unknown && (target?.minutes||0)+item.minutes<=capacity;
      });
      if (!destination) continue;
      const targetKey=key(ownerId,destination);
      const target=days.get(targetKey) || {items:[],minutes:0,unknown:0};
      target.minutes+=item.minutes;
      days.set(targetKey,target);
      group.minutes-=item.minutes;
      moves.push({id:item.id,title:item.title,code:item.code,date,to:destination,rowVersion:item.rowVersion});
      conflict.remaining=Math.max(0,group.minutes-capacity);
      if (!conflict.remaining) break;
    }
  }
  return {capacity,from,to,conflicts,moves};
}

module.exports = { optimize, tomorrow };
