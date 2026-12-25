export function displayMatch(innings) {
  return { match: Math.floor((innings - 1) / 2) + 1, innings: (innings - 1) % 2 + 1 };
}

export function matchResult(first, second, homeTeam, awayTeam) {
  if (!first || !second) return null;
  if (second.runs > first.runs) return `${awayTeam} won by ${10 - second.wickets} wickets`;
  if (second.runs < first.runs) return `${homeTeam} won by ${first.runs - second.runs} runs`;
  return 'Match tied';
}

export const PLAYER_NAMES = ['Aarav Shah','Rohan Mehta','Dev Kapoor','Karan Rao','Ishan Malhotra','Arjun Sen','Vikram Nair','Kabir Joshi','Neil Desai','Samir Bhat','Aditya Roy'];

// The simulator uses the same starting order in each innings. Legacy deliveries
// without player names must not be presented as a certain current striker.
export function advanceCrease(previous, ball, legalBallsBefore) {
  if (!ball.batter || !ball.batter.includes(' · ')) return null;
  if (!previous && legalBallsBefore > 0) return null;
  const team = ball.batter.split(' · ')[0];
  const name = index => `${team} · ${PLAYER_NAMES[index - 1]}`;
  const state = previous || { striker: 1, nonstriker: 2, nextBatter: 3 };
  if (name(state.striker) !== ball.batter) return null;
  let { striker, nonstriker, nextBatter } = state;
  if (ball.wicket && nextBatter <= 11) { striker = nextBatter; nextBatter++; }
  if (ball.runs % 2 === 1) [striker, nonstriker] = [nonstriker, striker];
  if (ball.legal && (legalBallsBefore + 1) % 6 === 0) [striker, nonstriker] = [nonstriker, striker];
  return { striker, nonstriker, nextBatter, strikerName: name(striker) };
}
