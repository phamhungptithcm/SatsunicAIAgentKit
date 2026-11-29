import React, { useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
type Task = { id: number; title: string };
function App() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [title, setTitle] = useState('');
  const [phase, setPhase] = useState<'ready'|'loading'|'error'>('ready');
  const input = useRef<HTMLInputElement>(null);
  const mode = new URLSearchParams(location.search).get('mode');
  const allowed = mode !== 'readonly';
  useLayoutEffect(() => { if (phase === 'ready' && tasks.length) input.current?.focus(); }, [phase, tasks.length]);
  async function add(event: React.FormEvent) {
    event.preventDefault(); if (!title.trim() || !allowed) return;
    setPhase('loading'); await new Promise(resolve => setTimeout(resolve, 100));
    if (mode === 'error') { setPhase('error'); return; }
    setTasks(current => [...current, { id: current.length + 1, title: title.trim() }]);
    setTitle(''); setPhase('ready');
  }
  return <main><h1>Engineering tasks</h1><p>Keep a small, verified work list.</p>
    {!allowed && <p role="status">Read-only access. Ask the project owner for edit access.</p>}
    <form onSubmit={add}><label htmlFor="title">Task title</label><input ref={input} id="title" value={title} onChange={event => setTitle(event.target.value)} disabled={!allowed || phase==='loading'} required maxLength={120}/><button disabled={!allowed || phase==='loading'} type="submit">{phase==='loading'?'Adding…':'Add task'}</button></form>
    {phase==='error' && <p role="alert">Could not save. Your text is preserved; try again.</p>}
    <section aria-label="Task list"><h2>Tasks</h2>{!tasks.length ? <p>No tasks yet.</p> : <ul>{tasks.map(task => <li key={task.id}>{task.title}</li>)}</ul>}</section>
  </main>;
}
createRoot(document.getElementById('root')!).render(<App/>);
