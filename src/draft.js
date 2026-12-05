export function trackDraftEdit(draft, value, selection) {
  const { value: previous, start, end } = draft;
  if (value === previous) return draft;
  if (!value.trim() || (selection?.value === previous && selection.start <= start && selection.end >= end)) {
    return null;
  }

  // Retrace the changed span when an edit shifts the prompt inside the composer.
  let changeStart = 0;
  while (changeStart < previous.length && changeStart < value.length &&
         previous[changeStart] === value[changeStart]) changeStart++;
  let oldEnd = previous.length;
  let newEnd = value.length;
  while (oldEnd > changeStart && newEnd > changeStart && previous[oldEnd - 1] === value[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }
  if (changeStart <= start && oldEnd >= end) return null;

  const shift = newEnd - oldEnd;
  const nextStart = oldEnd <= start ? start + shift : Math.min(start, changeStart);
  const nextEnd = changeStart >= end ? end : Math.max(newEnd, end + shift);
  return value.slice(nextStart, nextEnd).trim()
    ? { ...draft, value, start: nextStart, end: nextEnd }
    : null;
}
