const ZONES = { front: 35, back: 16 };
const RULES = { ssq: { front: [6, 33], back: [1, 16] }, dlt: { front: [5, 35], back: [2, 12] } };

function consecutive(previous, current) {
  return Boolean(previous && previous.slice(0, 4) === current.slice(0, 4)
    && Number(current.slice(4)) === Number(previous.slice(4)) + 1);
}

function validate(draw) {
  if (!draw || !RULES[draw.game] || typeof draw.issue !== "string"
    || !/^\d{7}$/.test(draw.issue) || Number(draw.issue.slice(4)) === 0) {
    throw new TypeError("Invalid lottery game or full issue number.");
  }
  for (const zone of Object.keys(ZONES)) {
    const [count, max] = RULES[draw.game][zone];
    const numbers = draw[zone];
    if (!Array.isArray(numbers) || numbers.length !== count
      || new Set(numbers).size !== count
      || numbers.some((n) => !Number.isInteger(n) || n < 1 || n > max)) {
      throw new TypeError(`Invalid ${draw.game} ${draw.issue} ${zone} numbers.`);
    }
  }
}

/**
 * Full-archive model. Filter for display only AFTER this call: omissions and
 * connections must retain their historical context.
 */
export function buildChart(draws) {
  const byIssue = new Map();
  for (const draw of draws) {
    validate(draw);
    let row = byIssue.get(draw.issue);
    if (!row) {
      row = { issue: draw.issue, ssq: null, dlt: null };
      byIssue.set(draw.issue, row);
    }
    if (row[draw.game]) throw new Error(`Duplicate draw: ${draw.game} ${draw.issue}`);
    row[draw.game] = draw;
  }

  const rows = [...byIssue.values()].sort((a, b) => a.issue.localeCompare(b.issue));
  const state = Object.fromEntries(Object.entries(ZONES).map(([zone, count]) => [
    zone, Array.from({ length: count }, () => ({ run: 0, known: false })),
  ]));
  let previous;
  for (const row of rows) {
    const continuous = consecutive(previous?.issue, row.issue);
    row.complete = Boolean(row.ssq && row.dlt);
    row.adjacentPrevious = Boolean(continuous && row.complete && previous.complete);
    for (const [zone, max] of Object.entries(ZONES)) {
      row[zone] = Array.from({ length: max }, (_, index) => {
        const number = index + 1;
        const sources = ["ssq", "dlt"].filter((game) => row[game]?.[zone].includes(number));
        const cellState = state[zone][index];
        if (!continuous) Object.assign(cellState, { run: 0, known: false });
        let omission = null;
        if (sources.length) {
          omission = 0;
          Object.assign(cellState, { run: 0, known: true });
        } else if (row.complete) {
          omission = ++cellState.run;
        } else {
          // A missing game may still have drawn this number. Absence is unknown.
          Object.assign(cellState, { run: 0, known: false });
        }
        return {
          number, count: sources.length, sources, omission,
          lowerBound: omission !== null && !cellState.known,
          horizontal: false, vertical: false, diagonal: false,
        };
      });
    }
    previous = row;
  }

  for (const edge of chainEdges(rows)) {
    byIssue.get(edge.fromIssue)[edge.zone][edge.from - 1][edge.kind] = true;
    byIssue.get(edge.toIssue)[edge.zone][edge.to - 1][edge.kind] = true;
  }
  return rows;
}

/** Each connection occurs exactly once, with both numbered endpoints explicit. */
export function chainEdges(rows) {
  const edges = [];
  let previous;
  for (const row of rows) {
    const mayLink = Boolean(previous?.complete && row.complete
      && consecutive(previous.issue, row.issue));
    for (const [zone, max] of Object.entries(ZONES)) {
      for (let index = 0; index < max; index++) {
        if (!row[zone][index].count) continue;
        const number = index + 1;
        if (index + 1 < max && row[zone][index + 1].count) {
          edges.push({
            fromIssue: row.issue, toIssue: row.issue, zone,
            from: number, to: number + 1, kind: "horizontal",
          });
        }
        if (!mayLink) continue;
        for (const offset of [-1, 0, 1]) {
          const priorIndex = index + offset;
          if (priorIndex < 0 || priorIndex >= max || !previous[zone][priorIndex].count) continue;
          edges.push({
            fromIssue: previous.issue, toIssue: row.issue, zone,
            from: priorIndex + 1, to: number,
            kind: offset === 0 ? "vertical" : "diagonal",
          });
        }
      }
    }
    previous = row;
  }
  return edges;
}
