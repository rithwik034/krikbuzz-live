import React, { useEffect, useRef, useState } from 'react';
import { nextPrediction } from './prediction.js';
import { stripTeamPrefixes } from './player-display.js';

async function request(path, { method = 'GET', body, token } = {}) {
  const response = await fetch(path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  let data; try { data = await response.json(); } catch { throw new Error('The server returned an unexpected response.'); }
  if (!response.ok) throw new Error(data.error || 'The request could not be completed.');
  return data;
}

const inningsLabel = innings => `Match ${Math.floor((innings - 1) / 2) + 1} · Innings ${(innings - 1) % 2 + 1}`;
const predictionResult = points => points == null ? 'Pending' : points === 10 ? 'Exact · 10 pts' : points === 3 ? 'Adjacent · 3 pts' : 'Miss · 0 pts';

export default function Features({ innings, legalBalls, wickets, currentRuns = 0, matchTarget = null, lastSeq, liveEvent, connection, teams = [] }) {
  const [tab, setTab] = useState('predictions');
  const [session, setSession] = useState(() => { try { return JSON.parse(sessionStorage.getItem('krikbuzz-session') || 'null'); } catch { return null; } });
  const [signup, setSignup] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [bucket, setBucket] = useState('0-5');
  const [leaderboard, setLeaderboard] = useState([]);
  const [leaderboardStatus, setLeaderboardStatus] = useState('loading');
  const [predictions, setPredictions] = useState([]);
  const [predictionStatus, setPredictionStatus] = useState('loading');
  const [predictionRevision, setPredictionRevision] = useState(0);
  const [chat, setChat] = useState([]);
  const [chatStatus, setChatStatus] = useState('loading');
  const [text, setText] = useState('');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef(null);
  const questionRef = useRef('');
  const speechSupported = Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  const token = session?.token;
  const target = nextPrediction(innings, legalBalls, wickets, currentRuns, matchTarget);
  useEffect(() => () => { if (recognitionRef.current) { recognitionRef.current.onend = null; recognitionRef.current.abort(); } }, []);
  useEffect(() => { if (tab !== 'ask' && recognitionRef.current) recognitionRef.current.stop(); }, [tab]);

  useEffect(() => {
    let cancelled = false;
    if (connection !== 'Live') return () => { cancelled = true; };
    request('/api/matches/demo/leaderboard').then(data => { if (!cancelled) { setLeaderboard(data.leaderboard || []); setLeaderboardStatus('ready'); } }).catch(() => { if (!cancelled) setLeaderboardStatus('error'); });
    return () => { cancelled = true; };
  }, [lastSeq, connection]);
  useEffect(() => {
    let cancelled = false;
    if (!token) { setPredictions([]); setPredictionStatus('loading'); return () => { cancelled = true; }; }
    if (connection !== 'Live') return () => { cancelled = true; };
    request('/api/matches/demo/predictions', { token }).then(data => {
      if (!cancelled) { setPredictions(data.predictions || []); setPredictionStatus('ready'); }
    }).catch(() => { if (!cancelled) setPredictionStatus('error'); });
    return () => { cancelled = true; };
  }, [token, connection, lastSeq, predictionRevision]);
  useEffect(() => {
    if (liveEvent?.type !== 'chat') return;
    setChat(previous => previous.some(item => item.id === liveEvent.id) ? previous : [...previous, liveEvent].slice(-50));
  }, [liveEvent]);
  useEffect(() => {
    if (connection !== 'Live') return;
    let cancelled = false;
    request('/api/matches/demo/chat').then(data => {
      if (cancelled) return;
      setChat(previous => [...new Map([...(data.messages || []), ...previous].map(item => [item.id, item])).values()].sort((a, b) => a.id - b.id).slice(-50));
      setChatStatus('ready');
    }).catch(() => { if (!cancelled) setChatStatus('error'); });
    return () => { cancelled = true; };
  }, [connection]);

  async function perform(action) {
    setError(''); setNotice(''); setBusy(true);
    try { await action(); } catch (err) { setError(err.message || 'Something went wrong.'); } finally { setBusy(false); }
  }
  const authenticate = event => { event.preventDefault(); void perform(async () => {
    const data = await request(`/api/auth/${signup ? 'signup' : 'login'}`, { method: 'POST', body: signup ? { name, email, password } : { email, password } });
    setPredictions([]); setPredictionStatus('loading'); sessionStorage.setItem('krikbuzz-session', JSON.stringify(data)); setSession(data); setPassword(''); setNotice(`Signed in as ${data.user.name}.`);
  }); };
  const signOut = () => { sessionStorage.removeItem('krikbuzz-session'); setSession(null); setPredictions([]); setNotice('Signed out.'); setError(''); };
  const predict = () => void perform(async () => { if (!target) return; await request('/api/matches/demo/predictions', { method: 'POST', token, body: { innings:target.innings, over:target.over, bucket } }); setPredictionRevision(value => value + 1); setNotice(`Prediction saved for ${inningsLabel(target.innings)}, over ${target.over}.`); });
  const sendChat = event => { event.preventDefault(); void perform(async () => { await request('/api/matches/demo/chat', { method: 'POST', token, body: { text } }); setText(''); }); };
  const updateQuestion = value => { questionRef.current = value; setQuestion(value); setAnswer(''); };
  const ask = event => { event.preventDefault(); const asked = question; setAnswer(''); void perform(async () => { const data = await request('/api/matches/demo/ask', { method: 'POST', body: { question:asked } }); if (questionRef.current === asked) setAnswer(data.answer); }); };
  const dictate = () => {
    if (listening && recognitionRef.current) { recognitionRef.current.stop(); return; }
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) return;
    try {
      const recognition = new SpeechRecognition();
      recognitionRef.current = recognition;
      recognition.lang = 'en-IN'; recognition.interimResults = false; recognition.maxAlternatives = 1;
      recognition.onresult = event => { const spoken = event.results?.[0]?.[0]?.transcript; if (spoken) updateQuestion(spoken.slice(0, 500)); };
      recognition.onerror = event => { if (event.error !== 'aborted') setError('Voice input could not start. Check microphone permission or type your question.'); };
      recognition.onend = () => { setListening(false); recognitionRef.current = null; };
      setError(''); setListening(true); recognition.start();
    } catch { recognitionRef.current = null; setListening(false); setError('Voice input is unavailable. Please type your question.'); }
  };
  const tabs = [['predictions', 'Predict'], ['chat', 'Chat'], ['ask', 'Ask']];
  const navigateTabs = event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const current = tabs.findIndex(([id]) => id === tab);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (current + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    setTab(tabs[next][0]); setError(''); setNotice('');
    event.currentTarget.querySelectorAll('[role="tab"]')[next]?.focus();
  };

  return <section className="features-card" aria-label="Match activities">
    <p className="kicker">GET IN THE GAME</p><h2>Match centre</h2>
    <div className="feature-tabs" role="tablist" aria-label="Match activities" onKeyDown={navigateTabs}>{tabs.map(([id, label]) => <button type="button" role="tab" id={`match-tab-${id}`} aria-controls={`match-panel-${id}`} aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} key={id} onClick={() => { setTab(id); setError(''); setNotice(''); }}>{label}</button>)}</div>
    {error && <p className="feature-error" role="alert">{error}</p>}{notice && <p className="feature-notice" role="status">{notice}</p>}
    {!session ? <form className="feature-form" onSubmit={authenticate}><p>Sign in to make predictions and join the conversation.</p>{signup && <label>Name<input value={name} onChange={event => setName(event.target.value)} autoComplete="name" required maxLength={100} /></label>}<label>Email<input type="email" value={email} onChange={event => setEmail(event.target.value)} autoComplete="email" required /></label><label>Password<input type="password" value={password} onChange={event => setPassword(event.target.value)} autoComplete={signup ? 'new-password' : 'current-password'} minLength={8} required /></label><button className="primary-button" disabled={busy}>{signup ? 'Create account' : 'Sign in'}</button><button className="text-button" type="button" onClick={() => setSignup(!signup)}>{signup ? 'Already have an account? Sign in' : 'New here? Create an account'}</button></form> : <div className="signed-in">Signed in as <strong>{session.user.name}</strong><button type="button" className="text-button" onClick={signOut}>Sign out</button></div>}
    {tab === 'predictions' && <div className="feature-content" role="tabpanel" id="match-panel-predictions" aria-labelledby="match-tab-predictions"><h3>Predict the next over</h3><p>{target ? `${inningsLabel(target.innings)} · Over ${target.over}. Pick a runs range before the over starts.` : 'No upcoming over is available.'}</p><div className="bucket-options">{['0-5', '6-10', '11+'].map(value => <button type="button" key={value} aria-pressed={bucket === value} onClick={() => setBucket(value)}>{value}</button>)}</div><button type="button" className="primary-button" disabled={!token || !target || busy || connection !== 'Live'} onClick={predict}>Submit prediction</button><p className="feature-hint">{connection !== 'Live' ? 'Reconnect to submit a prediction.' : !token ? 'Sign in to predict.' : !target ? 'Wait for the next innings.' : 'Predictions close when this over starts.'}</p><h3>Leaderboard</h3>{leaderboard.length ? <ol className="leaderboard">{leaderboard.slice(0, 10).map(row => <li key={row.id}><span>{row.name}</span><strong>{row.points} pts</strong></li>)}</ol> : <p>{connection !== 'Live' ? 'Leaderboard unavailable while offline.' : leaderboardStatus === 'loading' ? 'Loading leaderboard…' : leaderboardStatus === 'error' ? 'Leaderboard unavailable; retrying.' : 'No predictions yet. Be the first!'}</p>}{leaderboard.length > 0 && (connection !== 'Live' || leaderboardStatus === 'error') && <p>Leaderboard may be out of date.</p>}<h3>My predictions</h3>{!token ? <p>Sign in to see your predictions.</p> : predictions.length ? <ol className="leaderboard">{predictions.map(item => <li key={item.id}><span>{inningsLabel(item.innings)} · Over {item.over} · {item.bucket} runs</span><strong>{predictionResult(item.points)}</strong></li>)}</ol> : <p>{connection !== 'Live' ? 'Predictions unavailable while offline.' : predictionStatus === 'loading' ? 'Loading predictions…' : predictionStatus === 'error' ? 'Prediction history unavailable.' : 'You have not made a prediction yet.'}</p>}{token && predictions.length > 0 && (connection !== 'Live' || predictionStatus === 'error') && <p>Prediction history may be out of date.</p>}</div>}
    {tab === 'chat' && <div className="feature-content" role="tabpanel" id="match-panel-chat" aria-labelledby="match-tab-chat"><h3>Fan chat</h3><p>Be respectful. Messages are moderated; limit five per ten seconds.</p><div className="chat-feed" aria-live="polite">{chat.length ? chat.map(item => <p key={item.id}><strong>{item.user?.name || 'Fan'}:</strong> {item.text}</p>) : <p>{connection !== 'Live' ? 'Chat unavailable while offline.' : chatStatus === 'loading' ? 'Loading chat…' : chatStatus === 'error' ? 'Chat history unavailable.' : 'No messages yet. Start the conversation!'}</p>}</div><form className="feature-form" onSubmit={sendChat}><label>Message<input value={text} onChange={event => setText(event.target.value)} maxLength={500} required disabled={!token || connection !== 'Live'} /></label><button className="primary-button" disabled={!token || busy || connection !== 'Live'}>Send message</button></form></div>}
    {tab === 'ask' && <div className="feature-content" role="tabpanel" id="match-panel-ask" aria-labelledby="match-tab-ask"><h3>Ask the match</h3><p>Ask about the current score, wickets, overs, run rate, or top scorer.</p><form className="feature-form" onSubmit={ask}><label>Question<input value={question} onChange={event => updateQuestion(event.target.value)} maxLength={500} required placeholder="What is the score?" /></label>{speechSupported ? <><button type="button" className="voice-button" aria-pressed={listening} onClick={dictate}>{listening ? 'Stop listening' : '🎙 Use voice'}</button><p className="feature-hint">Your browser may send audio to its speech provider. Review the text before asking.</p></> : <p className="feature-hint">Voice input is not supported in this browser; type your question.</p>}<button className="primary-button" disabled={busy || connection !== 'Live'}>Ask</button></form>{answer && <p className="answer" role="status">{stripTeamPrefixes(answer, teams)}</p>}</div>}
  </section>;
}
