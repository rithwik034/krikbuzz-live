import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import Features from './Features.jsx';

function App() {
  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]);
  const [connection, setConnection] = useState('Connecting');
  const [error, setError] = useState('');
  const [liveEvent, setLiveEvent] = useState(null);
  const [commentary, setCommentary] = useState({});
  const latest = useRef(0);

  useEffect(() => {
    let stopped = false, socket, retry;
    async function connect() {
      try {
        const [matchesResponse, ballsResponse] = await Promise.all([
          fetch('/api/matches'), fetch(`/api/matches/demo/balls?since=${latest.current}`),
        ]);
        if (!matchesResponse.ok || !ballsResponse.ok) throw new Error('The match service is unavailable.');
        const matches = await matchesResponse.json();
        const history = await ballsResponse.json();
        if (stopped) return;
        setMatch(matches.matches.find(item => item.id === 'demo') || null);
        setBalls(previous => {
          const merged = new Map([...previous, ...history.balls].map(ball => [ball.seq, ball]));
          return [...merged.values()].sort((a, b) => a.seq - b.seq);
        });
        if (history.balls.length) latest.current = history.balls.at(-1).seq;
        setError('');
        socket = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws?matchId=demo&since=${latest.current}`);
        socket.onopen = () => {
          setConnection('Live');
          fetch(`/api/matches/demo/commentary?since=${Math.max(0, latest.current - 50)}`)
            .then(response => { if (!response.ok) throw new Error('Commentary unavailable'); return response.json(); })
            .then(data => { if (!stopped) setCommentary(previous => ({ ...previous, ...Object.fromEntries(data.commentary.map(item => [item.seq, item.text])) })); })
            .catch(() => {});
        };
        socket.onmessage = event => {
          const ball = JSON.parse(event.data);
          if (ball.type === 'commentary') { setCommentary(previous => ({ ...previous, [ball.seq]: ball.text })); return; }
          if (ball.type !== 'ball') { setLiveEvent(ball); return; }
          if (ball.seq <= latest.current) return;
          latest.current = ball.seq;
          setBalls(previous => [...previous, ball]);
        };
        socket.onclose = () => { if (!stopped) { setConnection('Reconnecting'); retry = setTimeout(connect, 2000); } };
        socket.onerror = () => socket.close();
      } catch (err) {
        if (!stopped) { setError(err.message); setConnection('Offline'); retry = setTimeout(connect, 3000); }
      }
    }
    connect();
    return () => { stopped = true; clearTimeout(retry); socket?.close(); };
  }, []);

  const innings = balls.at(-1)?.innings ?? match?.innings ?? 1;
  const currentBalls = useMemo(() => balls.filter(ball => ball.innings === innings), [balls, innings]);
  const score = useMemo(() => {
    const runs = currentBalls.reduce((sum, ball) => sum + ball.runs, 0);
    const wickets = currentBalls.filter(ball => ball.wicket).length;
    const legal = currentBalls.filter(ball => ball.legal).length;
    return { runs, wickets, overs: `${Math.floor(legal / 6)}.${legal % 6}`, rate: legal ? (runs * 6 / legal).toFixed(2) : '0.00' };
  }, [currentBalls]);
  const recent = currentBalls.slice(-6);

  return <div className="shell">
    <header className="header"><a className="brand" href="/" aria-label="Krikbuzz Live home"><span className="brand-mark">K</span><span>KRIKBUZZ <b>LIVE</b></span></a><span className="header-note">THE MATCH NEVER STOPS</span><span className={`status ${connection === 'Live' ? 'on' : ''}`}><i />{connection}</span></header>
    <main>
      <div className="eyebrow"><span className="dot" /> LIVE MATCH CENTRE <span className="eyebrow-end">DEMO MATCH / 01</span></div>
      <div className="intro"><div><p className="kicker">EVERY BALL. EVERY MOMENT.</p><h1>Cricket, <em>as it happens.</em></h1><p>Your front-row seat to the match, one delivery at a time.</p></div><div className="match-label">THE LIVE<br/><strong>EXPERIENCE <span>↗</span></strong></div></div>
      {error && <p className="error" role="alert">{error} Retrying automatically.</p>}
      <div className="layout"><section className="main-column" aria-label="Match score and ball feed">
        <article className="score-card"><div className="card-top"><span><i className="dot" /> LIVE NOW <span className="separator">/</span> DEMO MATCH</span><span>INNINGS {innings}</span></div>
          <div className="teams"><div className="team"><span className="crest orange">M</span><div><h2>{match?.homeTeam || 'Mumbai Meteors'}</h2><p>HOME TEAM</p></div></div><span className="versus">VS</span><div className="team away"><div><h2>{match?.awayTeam || 'Bengaluru Blazers'}</h2><p>AWAY TEAM</p></div><span className="crest blue">B</span></div></div>
          <div className="score-row"><div><p className="label">CURRENT SCORE</p><strong className="score">{score.runs}<span> / {score.wickets}</span></strong></div><div className="score-meta"><div><p className="label">OVERS</p><strong>{score.overs}</strong></div><div><p className="label">RUN RATE</p><strong>{score.rate}</strong></div></div></div>
          <div className="last-over"><span>RECENT BALLS</span><div className="bubbles">{recent.length ? recent.map(ball => <span key={ball.seq} className={`bubble ${ball.wicket ? 'wicket' : ball.runs >= 4 ? 'boundary' : ''}`}>{ball.wicket ? 'W' : ball.runs}</span>) : <span className="muted">Waiting for the first ball…</span>}</div></div>
        </article>
        <section className="feed"><div className="section-heading"><div><p className="kicker">THE ACTION, AS IT UNFOLDS</p><h2>Ball-by-ball <span>↗</span></h2></div><span className="subtle">LATEST FIRST</span></div><div aria-live="polite" className="feed-list">{[...balls].reverse().slice(0, 12).map(ball => <div className="feed-row" key={ball.seq}><span className={`bubble ${ball.wicket ? 'wicket' : ball.runs >= 4 ? 'boundary' : ''}`}>{ball.wicket ? 'W' : ball.runs}</span><div><strong>{ball.wicket ? 'Wicket!' : ball.runs === 0 ? 'Dot ball' : `${ball.runs} ${ball.runs === 1 ? 'run' : 'runs'}`}</strong><p>Innings {ball.innings} · delivery #{ball.seq}</p><p>{commentary[ball.seq] || 'Commentary not available yet.'}</p></div><span className="feed-time">{new Date(ball.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></div>)}{!balls.length && <p className="empty">The live feed will appear when the first delivery arrives.</p>}</div></section>
      </section><aside className="side-column"><Features innings={innings} legalBalls={currentBalls.filter(ball => ball.legal).length} lastSeq={balls.at(-1)?.seq ?? 0} liveEvent={liveEvent} connection={connection} /><div className="note"><span>✳</span><div><strong>ALWAYS IN THE GAME</strong><p>If you lose connection, the feed catches up using delivery sequence numbers.</p></div></div></aside></div>
    </main><footer>KR<span>✳</span>KB UZZ LIVE <span>MADE FOR THE MOMENTS THAT MATTER.</span><span>DEMO PROJECT · IN PROGRESS</span></footer>
  </div>;
}

createRoot(document.getElementById('root')).render(<App />);
