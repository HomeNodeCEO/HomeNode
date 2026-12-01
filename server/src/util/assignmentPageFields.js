import { isUrarPlaceholder } from './urarScalarValidation.js';

export function assignmentIdentifier(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return !isUrarPlaceholder(text) && /^(?=[A-Za-z0-9 .\/#-]*\d)[A-Za-z0-9][A-Za-z0-9 .\/#-]{0,79}$/.test(text)
    ? text : null;
}

export function assignmentOtherDescription(value) {
  return /^asset management$/i.test(value) ? 'Asset Management'
    : /^(?:Foreclosure|Liquidation|REO)$/i.test(value) ? value : null;
}

const compact = value => value.trim().replace(/\s+/g, ' ');
const borrowerLabelText = String.raw`(?:(?:co[ -]?|additional\s+)borrower(?:\s+name)?|borrower(?:s|\(s\)|\s+names?(?:\(s\))?|\s+(?:#\s*)?\d{1,2}(?:\s+name)?|\s+name\s+(?:#\s*)?\d{1,2})?)`;
const borrowerLabel = new RegExp(String.raw`^${borrowerLabelText}\s*[:=]\s*(.*)$`, 'i');
const borrowerSuffix = /\s+(?:(?:Co[ -]?)?Borrower\s+(?:Email|Phone)|Email|Phone|Work Phone|Cell Phone|Home Phone|Contact Person)\s*[:=]/i;

// Group only a labeled Borrower Information block or explicit distinct roles.
// Repeated ambiguous primary labels remain separate review alternatives.
export function assignmentBorrowers(entries, diagnose = () => {}) {
  let block = 0, activeBlock = 0;
  const observations = [];
  const splitLabels = new RegExp(String.raw`\s+(?=${borrowerLabelText}\s*[:=])`, 'gi');
  const lines = entries.flatMap(entry => entry.line.split(splitLabels).map(line => ({ ...entry, line })));
  let hasLabel = false;
  for (const [index, entry] of lines.entries()) {
    const line = entry.line.trim();
    const page = entry.page_number ?? entry.page;
    if (/^Borrower Information$/i.test(line)) { activeBlock = ++block; continue; }
    if (/^(?:Client Instructions|Order Information|Lender Information|Vendor Information|Property Information|Fee Details|Scope of Work)$/i.test(line)) {
      activeBlock = 0; continue;
    }
    const match = line.match(borrowerLabel) ?? (borrowerLabel.test(line + ':') ? ['', ''] : null);
    if (!match) continue;
    hasLabel = true;
    const next = lines[index + 1];
    const nextLine = (next?.page_number ?? next?.page) === page ? next.line : '';
    const raw = match[1] || (/^[\p{L}][\p{L}\p{M} .,'’&;-]{1,299}$/u.test(nextLine)
      && !borrowerLabel.test(nextLine + ':')
      && !/^(?:lender|client|vendor|owner|buyer|name|borrower information|client instructions)$/i.test(nextLine) ? nextLine : '');
    const value = compact(raw.split(borrowerSuffix)[0]);
    if (!value) { diagnose('labeled_value_missing', page); continue; }
    if (/[:=]/u.test(value)) { diagnose('ambiguous_labeled_value', page); continue; }
    if (value.length > 300 || isUrarPlaceholder(value) || !/\p{L}/u.test(value) || /\uFFFD/u.test(value)) {
      diagnose('labeled_value_unparseable', page); continue;
    }
    const role = line.split(/[:=]/, 1)[0].trim().toLowerCase();
    const numbered = role.match(/\d{1,2}$/)?.[0] ?? role.match(/\d{1,2}(?=\s+name$)/)?.[0];
    const qualifier = numbered ? String(Number(numbered)) : /^(?:co[ -]?borrower|additional borrower)/.test(role) ? 'additional' : 'primary';
    observations.push({ value, qualifier, block: activeBlock, page,
      excerpt: match[1] ? line : line + '\n' + nextLine });
  }
  if (!hasLabel) diagnose('label_not_found');
  const byValue = new Map();
  for (const item of observations) if (!byValue.has(item.value)) byValue.set(item.value, item);
  const distinct = [...byValue.values()];
  const qualifiers = distinct.map(item => item.qualifier);
  const oneBlock = Boolean(distinct[0]?.block) && distinct.every(item => item.block === distinct[0].block);
  const explicitDistinctRoles = qualifiers.some(role => role !== 'primary') && new Set(qualifiers).size === qualifiers.length;
  const joinNames = group => group.map(item => item.value.split(/\s*&\s*|\s*;\s*/u)
    .map(name => name.trim()).filter(Boolean).join(' & ')).join(' & ');
  // A single borrower name can include a comma; never use it as a separator.
  const group = oneBlock || explicitDistinctRoles ? [distinct] : distinct.map(item => [item]);
  return group.filter(items => items.length).map(items => ({
    value: joinNames(items), page: items[0].page,
    excerpt: items.map(item => items.length === 1 ? item.excerpt : `[p. ${item.page}] ${item.excerpt}`).join('\n'),
  })).filter(item => item.value.length <= 300);
}
