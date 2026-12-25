// Team-qualified names remain intact in storage and match logic. The heading
// already identifies the side, so only strip the prefix when rendering names.
export function shortPlayerName(name) {
  if (typeof name !== 'string') return '';
  const separator = name.indexOf(' · ');
  return separator < 0 ? name : name.slice(separator + 3);
}

export function stripTeamPrefixes(text, teams) {
  if (typeof text !== 'string') return text;
  return teams.filter(team => typeof team === 'string' && team).reduce((value, team) => value.replaceAll(`${team} · `, ''), text);
}
