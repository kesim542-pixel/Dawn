'use strict';

/**
 * Recursive-descent spintax resolver.
 * Handles unlimited nesting: {Hello|Hi|Hey {there|friend}}
 */
function spin(template) {
  let pos = 0;

  function parse() {
    let text = '';
    while (pos < template.length) {
      const ch = template[pos];
      if (ch === '{')            { pos++; text += parseGroup(); }
      else if (ch === '|' || ch === '}') break;
      else                       { text += ch; pos++; }
    }
    return text;
  }

  function parseGroup() {
    const alts = [parse()];
    while (pos < template.length && template[pos] === '|') { pos++; alts.push(parse()); }
    if (template[pos] === '}') pos++;
    return alts[Math.floor(Math.random() * alts.length)];
  }

  return parse();
}

module.exports = { spin };
