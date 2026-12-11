const sessions = new Map();

export const createSession = (id, user) => {
  sessions.set(id, { user, createdAt: Date.now() });
};

export const getSession = (id) => sessions.get(id);

export const deleteSession = (id) => {
  sessions.delete(id);
};
