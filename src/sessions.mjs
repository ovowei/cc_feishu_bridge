const sessions = new Map(); // shortId -> { sessionId, cwd, lastActivity }
let currentId = null;
let nextId = 1;

export function addOrUpdate(sessionId, cwd) {
  // Check if this sessionId already exists
  for (const [shortId, s] of sessions) {
    if (s.sessionId === sessionId) {
      s.cwd = cwd || s.cwd;
      s.lastActivity = new Date().toISOString();
      return shortId;
    }
  }
  // New session
  const shortId = String(nextId++);
  sessions.set(shortId, {
    sessionId,
    cwd: cwd || null,
    lastActivity: new Date().toISOString(),
  });
  return shortId;
}

export function getByShortId(shortId) {
  return sessions.get(shortId) || null;
}

export function getBySessionId(sessionId) {
  for (const [shortId, s] of sessions) {
    if (s.sessionId === sessionId) return { shortId, ...s };
  }
  return null;
}

export function listAll() {
  const list = [];
  for (const [shortId, s] of sessions) {
    list.push({ shortId, ...s, isCurrent: shortId === currentId });
  }
  return list;
}

export function setCurrent(shortId) {
  if (!sessions.has(shortId)) return false;
  currentId = shortId;
  return true;
}

export function getCurrent() {
  if (!currentId || !sessions.has(currentId)) return null;
  return { shortId: currentId, ...sessions.get(currentId) };
}

export function clear() {
  sessions.clear();
  currentId = null;
}
