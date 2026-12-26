import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import Features from './Features.jsx';
import { applyBall } from './score.js';
import { applyScorecard, dismissalLabel } from './scorecard.js';
import { mergeSummary } from './summary.js';
import { displayMatch, matchResult } from './match-display.js';
import { groupOvers } from './overs.js';
import { shortPlayerName, stripTeamPrefixes } from './player-display.js';
import { startHeartbeat } from './heartbeat.js';

if (import.meta.env.PROD && 'serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

function OverRow({ over }) {
  return <div className="over-row"><span className="over-number">Over {over.over}</span><div className="over-balls" aria-label={`Deliveries in over ${over.over}`}>
    {over.balls.length ? over.balls.map(ball => <span key={ball.seq} className={`bubble ${ball.wicket ? 'wicket' : ball.runs >= 4 ? 'boundary' : ''}`} aria-label={`${ball.wicket ? 'Wicket' : `${ball.runs} ${ball.runs === 1 ? 'run' : 'runs'}`}${ball.legal ? '' : ', illegal delivery'}`} title={ball.legal ? undefined : 'Illegal delivery'}>{ball.wicket ? (ball.runs ? `W+${ball.runs}` : 'W') : ball.runs}{ball.legal ? '' : '*'}</span>) : <span className="over-waiting">Waiting for the first ball</span>}
  </div><strong className="over-total">{over.runs} {over.runs === 1 ? 'run' : 'runs'}</strong></div>;
}

function App() {
  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]);
  const [inningsBalls, setInningsBalls] = useState(null);
  const [connection, setConnection] = useState('Connecting');
  const [error, setError] = useState('');
  const [liveEvent, setLiveEvent] = useState(null);
  const [commentary, setCommentary] = useState({});
  const [scorecard, setScorecard] = useState(null);
  const [summary, setSummary] = useState(null);
  const [selectedTeam, setSelectedTeam] = useState(null);
  const [previousCard, setPreviousCard] = useState(null);
  const [previousError, setPreviousError] = useState(false);
  const [cardRetry, setCardRetry] = useState(0);
  const [savedAt, setSavedAt] = useState(null);
  const [matchContext, setMatchContext] = useState(null);
  const latest = useRef(0);
  const initialized = useRef(false);

  useEffect(() => {
    let stopped = false, socket, retry, stopHeartbeat;
    async function connect() {
      try {
        // The snapshot bootstraps a new client only. On reconnect, retain the
        // last delivered sequence so the server can replay every missed ball.
        if (!initialized.current) {
          const response = await fetch('/api/matches/demo/snapshot');
          if (!response.ok) throw new Error('The match service is unavailable.');
          const snapshot = await response.json();
          if (stopped) return;
          setMatch(snapshot.match);
          setScorecard(snapshot.scorecard);
          setBalls(snapshot.balls);
          setInningsBalls(Array.isArray(snapshot.inningsBalls) ? snapshot.inningsBalls : null);
          latest.current = snapshot.match.lastSeq;
          initialized.current = true;
        }
        socket = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws?matchId=demo&since=${latest.current}`);
        socket.onopen = () => {
          setError('');
          setConnection('Live');
          stopHeartbeat = startHeartbeat(socket);
          fetch(`/api/matches/demo/commentary?since=${Math.max(0, latest.current - 50)}`)
            .then(response => { if (!response.ok) throw new Error('Commentary unavailable'); return response.json(); })
            .then(data => { if (!stopped) setCommentary(previous => Object.fromEntries(Object.entries({ ...previous, ...Object.fromEntries(data.commentary.map(item => [item.seq, item.text])) }).filter(([seq]) => Number(seq) > latest.current - 50))); })
            .catch(() => {});
        };
        socket.onmessage = event => {
          const ball = JSON.parse(event.data);
          if (ball.type === 'pong') return;
          if (ball.type === 'commentary') { setCommentary(previous => Object.fromEntries(Object.entries({ ...previous, [ball.seq]: ball.text }).filter(([seq]) => Number(seq) > latest.current - 50))); return; }
          if (ball.type === 'summary') { setSummary(previous => mergeSummary(previous, ball)); return; }
          if (ball.type !== 'ball') { setLiveEvent(ball); return; }
          if (ball.seq <= latest.current) return;
          latest.current = ball.seq;
          setBalls(previous => [...previous, ball].slice(-50));
          setInningsBalls(previous => previous === null ? null : previous.length && previous.at(-1).innings !== ball.innings ? [ball] : [...previous, ball]);
          setMatch(previous => applyBall(previous, ball));
          setScorecard(previous => previous ? applyScorecard(previous, ball) : previous);
        };
        socket.onclose = () => { stopHeartbeat?.(); if (!stopped) { setError('The live match service is unavailable.'); setConnection('Reconnecting'); retry = setTimeout(connect, 2000); } };
        socket.onerror = () => socket.close();
      } catch (err) {
        if (!stopped) {
          if (!initialized.current) {
            try {
              const saved = JSON.parse(localStorage.getItem('krikbuzz-offline-score') || 'null');
              if (saved?.match && saved?.scorecard && Array.isArray(saved.balls)) {
                setMatch(saved.match); setScorecard(saved.scorecard); setBalls(saved.balls);
                setInningsBalls(Array.isArray(saved.inningsBalls) ? saved.inningsBalls : null);
                latest.current = saved.match.lastSeq; initialized.current = true; setSavedAt(saved.savedAt);
              }
            } catch {}
          }
          setError('The live match service is unavailable.'); setConnection('Offline'); retry = setTimeout(connect, 3000);
        }
      }
    }
    connect();
    return () => { stopped = true; clearTimeout(retry); stopHeartbeat?.(); socket?.close(); };
  }, []);

  useEffect(() => {
    if (connection !== 'Live' || !match || !scorecard || match.lastSeq !== scorecard.lastSeq) return;
    if (inningsBalls?.length && inningsBalls.at(-1).seq !== match.lastSeq) return;
    try {
      const time = new Date().toISOString();
      localStorage.setItem('krikbuzz-offline-score', JSON.stringify({ match, scorecard, balls, inningsBalls, savedAt:time }));
      setSavedAt(time);
    } catch {}
  }, [connection, match, scorecard, balls, inningsBalls]);

  const innings = match?.innings ?? 1;
  const display = displayMatch(innings);
  useEffect(() => {
    if (!match) return;
    let cancelled = false, retry;
    const controller = new AbortController();
    const requested = innings % 2 === 0 ? [innings - 1] : innings > 2 ? [innings - 2, innings - 1] : [];
    if (!requested.length) { setMatchContext(null); return () => controller.abort(); }
    const loadContext = () => {
      Promise.all(requested.map(number => fetch(`/api/matches/demo/scorecard?innings=${number}`, { signal:controller.signal }).then(response => {
        if (!response.ok) throw new Error('Match context unavailable');
        return response.json();
      }))).then(cards => { if (!cancelled) setMatchContext({ forInnings:innings, cards }); })
        .catch(() => {
          if (!cancelled) { setMatchContext(null); retry = setTimeout(loadContext, 5000); }
        });
    };
    loadContext();
    return () => { cancelled = true; clearTimeout(retry); controller.abort(); };
  }, [match?.id, innings, connection]);
  useEffect(() => {
    if (!match) return;
    let cancelled = false;
    fetch('/api/matches/demo/summary').then(response => { if (!response.ok) throw new Error('Summary unavailable'); return response.json(); })
      .then(data => { if (!cancelled) setSummary(previous => mergeSummary(previous, data.summary)); }).catch(() => {});
    return () => { cancelled = true; };
  }, [match?.innings, connection]);
  const battingSide = innings % 2 === 1 ? 'home' : 'away';
  const activeSide = selectedTeam ?? battingSide;
  const selectedInnings = activeSide === battingSide ? innings : innings % 2 === 0 ? innings - 1 : 0;
  const visibleCard = selectedInnings === innings ? scorecard : previousCard?.innings === selectedInnings ? previousCard : null;
  const selectedName = activeSide === 'home' ? match?.homeTeam : match?.awayTeam;
  const bowlingName = activeSide === 'home' ? match?.awayTeam : match?.homeTeam;
  useEffect(() => {
    if (!match || selectedInnings < 1 || selectedInnings === innings) return;
    const controller = new AbortController();
    setPreviousError(false);
    fetch(`/api/matches/demo/scorecard?innings=${selectedInnings}`, { signal: controller.signal })
      .then(response => { if (!response.ok) throw new Error('Scorecard unavailable'); return response.json(); })
      .then(setPreviousCard).catch(error => { if (error.name !== 'AbortError') setPreviousError(true); });
    return () => controller.abort();
  }, [match?.id, selectedInnings, innings, cardRetry]);
  const score = match?.score ?? { runs: 0, wickets: 0, overs: '0.0', runRate: 0, legalBalls: 0 };
  const contextCards = matchContext?.forInnings === innings ? matchContext.cards : [];
  const matchTarget = innings % 2 === 0 && contextCards[0] ? contextCards[0].score.runs + 1 : null;
  const chaseEnded = matchTarget !== null && (score.runs >= matchTarget || score.wickets >= 10 || score.legalBalls >= 120);
  const overGroups = inningsBalls === null ? null : groupOvers(inningsBalls, innings, score.legalBalls, { inningsComplete: score.wickets >= 10 || score.legalBalls >= 120 || chaseEnded });
  const lastResult = innings % 2 === 1 && contextCards.length === 2
    ? matchResult(contextCards[0].score, contextCards[1].score, match.homeTeam, match.awayTeam) : null;

  return <div className="shell">
    <header className="header"><a className="brand" href="/" aria-label="Krikbuzz Live home"><span className="brand-mark">K</span><span>KRIKBUZZ <b>LIVE</b></span></a><span className="header-note">THE MATCH NEVER STOPS</span><span className={`status ${connection === 'Live' ? 'on' : ''}`}><i />{connection}</span></header>
    <main>
      <div className="eyebrow"><span className="dot" /> LIVE MATCH CENTRE <span className="eyebrow-end">DEMO MATCH / {display.match}</span></div>
      <div className="intro"><div><p className="kicker">EVERY BALL. EVERY MOMENT.</p><h1>Cricket, <em>as it happens.</em></h1><p>Your front-row seat to the match, one delivery at a time.</p></div><div className="match-label">THE LIVE<br/><strong>EXPERIENCE <span>↗</span></strong></div></div>
      {error && <p className="error" role="alert">{error} {savedAt ? `Showing saved score from ${new Date(savedAt).toLocaleString()}. ` : ''}Retrying automatically.</p>}
      {!match ? <p className="loading-card" role="status">{error ? 'No saved score is available. Reconnecting to the match…' : 'Loading the match…'}</p> : <div className="layout"><section className="main-column" aria-label="Match score and ball feed">
        <article className="score-card"><div className="card-top"><span><i className="dot" /> {connection === 'Live' ? 'LIVE NOW' : 'LAST AVAILABLE SCORE'} <span className="separator">/</span> DEMO MATCH {display.match}</span><span>INNINGS {display.innings}</span></div>
          <div className="teams"><div className="team"><span className="crest orange">M</span><div><h2>{match?.homeTeam || 'Mumbai Meteors'}</h2><p>HOME TEAM</p></div></div><span className="versus">VS</span><div className="team away"><div><h2>{match?.awayTeam || 'Bengaluru Blazers'}</h2><p>AWAY TEAM</p></div><span className="crest blue">B</span></div></div>
          <div className="score-row"><div><p className="label">CURRENT SCORE</p><strong className="score">{score.runs}<span> / {score.wickets}</span></strong></div><div className="score-meta"><div><p className="label">OVERS</p><strong>{score.overs}</strong></div><div><p className="label">RUN RATE</p><strong>{Number(score.runRate).toFixed(2)}</strong></div></div></div>
          {matchTarget !== null && <p className="scorecard-note">Target: {matchTarget} runs · {chaseEnded ? matchResult(contextCards[0].score, score, match.homeTeam, match.awayTeam) : `${match.awayTeam} needs ${matchTarget - score.runs} runs`}</p>}
          {lastResult && <p className="scorecard-note">Previous match: {lastResult}.</p>}
          {scorecard?.crease?.strikerName && score.wickets < 10 && <p className="scorecard-note">Next striker: {shortPlayerName(scorecard.crease.strikerName)}{scorecard.lastBowler ? ` · Last bowler: ${shortPlayerName(scorecard.lastBowler)}` : ''}</p>}
          <div className="overs-panel" aria-label="Over-by-over deliveries">
            {!overGroups ? <p className="over-waiting">Over details are unavailable from this saved score. Reload when online.</p> : <>
              {overGroups.current && <section aria-label="Current over"><h3>Current over</h3><OverRow over={overGroups.current}/></section>}
              <section aria-label="Previous overs"><h3>Previous overs · last 5</h3>{overGroups.previous.length ? <div className="previous-overs">{overGroups.previous.slice(0, 5).map(over => <OverRow key={over.over} over={over}/>)}</div> : <p className="over-waiting">No completed overs yet.</p>}</section>
            </>}
          </div>
        </article>
        <section className="scorecard-panel" aria-label="Team scorecards"><div className="section-heading"><div><p className="kicker">THE PLAYERS BEHIND THE SCORE</p><h2>Scorecard <span>↗</span></h2></div><span className="subtle">DEMO MATCH</span></div>
          <div className="team-selector" role="group" aria-label="Choose batting team"><button type="button" aria-pressed={activeSide === 'home'} onClick={() => setSelectedTeam('home')}>{match?.homeTeam || 'Mumbai Meteors'}</button><button type="button" aria-pressed={activeSide === 'away'} onClick={() => setSelectedTeam('away')}>{match?.awayTeam || 'Bengaluru Blazers'}</button></div>
          {selectedInnings < 1 ? <p className="empty">{selectedName} has not batted yet.</p> : previousError && selectedInnings !== innings ? <p className="empty" role="alert">Could not load this scorecard. <button type="button" className="text-button" onClick={() => setCardRetry(n => n + 1)}>Try again</button></p> : !visibleCard || visibleCard.innings !== selectedInnings ? <p className="empty">Loading scorecard…</p> : <>
          <p className="scorecard-note">Match {displayMatch(selectedInnings).match} · Innings {displayMatch(selectedInnings).innings} · {selectedInnings === innings ? (connection === 'Live' ? 'Live' : 'Last available') : 'Completed'} · {selectedName} batting</p>
          <p className="team-total">{selectedName} <strong>{(selectedInnings === innings ? score : visibleCard.score).runs} / {(selectedInnings === innings ? score : visibleCard.score).wickets}</strong> <span>({(selectedInnings === innings ? score : visibleCard.score).overs} overs)</span></p>
          {visibleCard.incomplete && <p className="scorecard-note">Some earlier deliveries lack player details. Figures below include only recorded deliveries and may be incomplete.</p>}
          <div className="table-wrap"><table><caption>{selectedName} batting</caption><thead><tr><th scope="col">Batter</th><th scope="col">Status</th><th scope="col">R</th><th scope="col">B</th><th scope="col">4s</th><th scope="col">6s</th><th scope="col">SR</th></tr></thead><tbody>{visibleCard.batters.map(p => <tr key={p.name}><th scope="row">{shortPlayerName(p.name)}</th><td>{dismissalLabel(p, visibleCard.incomplete)}</td><td>{p.runs}</td><td>{p.balls}</td><td>{p.fours}</td><td>{p.sixes}</td><td>{p.balls ? (p.runs * 100 / p.balls).toFixed(1) : '0.0'}</td></tr>)}</tbody></table>{!visibleCard.batters.length && <p className="empty">No recorded batter details yet.</p>}</div>
          <div className="table-wrap"><table><caption>{bowlingName} bowling</caption><thead><tr><th scope="col">Bowler</th><th scope="col">O</th><th scope="col">R</th><th scope="col">W</th><th scope="col">Econ</th></tr></thead><tbody>{visibleCard.bowlers.map(p => <tr key={p.name}><th scope="row">{shortPlayerName(p.name)}</th><td>{Math.floor(p.balls / 6)}.{p.balls % 6}</td><td>{p.runs}</td><td>{p.wickets}</td><td>{p.balls ? (p.runs * 6 / p.balls).toFixed(2) : '0.00'}</td></tr>)}</tbody></table></div><p className="scorecard-note">Players and deliveries are simulated. Each team shows its most recent innings.</p></>}</section>
        <section className="feed"><div className="section-heading"><div><p className="kicker">THE ACTION, AS IT UNFOLDS</p><h2>Ball-by-ball <span>↗</span></h2></div><span className="subtle">LATEST FIRST</span></div><div aria-live="polite" className="feed-list">{[...balls].reverse().slice(0, 12).map(ball => <div className="feed-row" key={ball.seq}><span className={`bubble ${ball.wicket ? 'wicket' : ball.runs >= 4 ? 'boundary' : ''}`}>{ball.wicket ? 'W' : ball.runs}</span><div><strong>{ball.wicket ? 'Wicket!' : ball.runs === 0 ? 'Dot ball' : `${ball.runs} ${ball.runs === 1 ? 'run' : 'runs'}`}</strong><p>Match {displayMatch(ball.innings).match} · Innings {displayMatch(ball.innings).innings} · delivery #{ball.seq}</p>{(ball.bowler || ball.batter) && <p>{shortPlayerName(ball.bowler) || "Unknown bowler"} to {shortPlayerName(ball.batter) || "unknown batter"}</p>}<p>{commentary[ball.seq] || 'Commentary not available yet.'}</p></div><span className="feed-time">{new Date(ball.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></div>)}{!balls.length && <p className="empty">The live feed will appear when the first delivery arrives.</p>}</div></section>
      </section><aside className="side-column"><Features teams={[match?.homeTeam, match?.awayTeam]} innings={innings} legalBalls={score.legalBalls} wickets={score.wickets} matchTarget={matchTarget} currentRuns={score.runs} lastSeq={match?.lastSeq ?? 0} liveEvent={liveEvent} connection={connection} /><section className="summary-card"><p className="kicker">THREE MOMENTS THAT MATTERED</p><h2>Innings highlights</h2>{!summary ? <p>Highlights will appear after an innings ends.</p> : !summary.highlights ? <p>Preparing highlights for match {displayMatch(summary.innings).match}, innings {displayMatch(summary.innings).innings}…</p> : <><p>Match {displayMatch(summary.innings).match} · Innings {displayMatch(summary.innings).innings} · AI-selected from match data</p><ol>{summary.highlights.map((line, index) => <li key={index}>{stripTeamPrefixes(line, [match?.homeTeam, match?.awayTeam])}</li>)}</ol></>}</section><div className="note"><span>✳</span><div><strong>ALWAYS IN THE GAME</strong><p>If you lose connection, the feed catches up using delivery sequence numbers.</p></div></div></aside></div>}
    </main><footer>KR<span>✳</span>KB UZZ LIVE <span>MADE FOR THE MOMENTS THAT MATTER.</span><span>SIMULATED DEMO</span></footer>
  </div>;
}

createRoot(document.getElementById('root')).render(<App />);
