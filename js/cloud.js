(function (global) {
  const AUTH_STORAGE_KEY = 'attrack_account_v1';

  function getConfig() {
    const cfg = global.AtTrackConfig || {};
    let override = {};
    try {
      override = JSON.parse(localStorage.getItem('attrack_cloud_cfg_v1') || '{}') || {};
    } catch (e) {}
    return {
      url: String(override.supabaseUrl || cfg.supabaseUrl || '').trim().replace(/\/+$/, ''),
      anonKey: String(override.supabaseAnonKey || cfg.supabaseAnonKey || '').trim()
    };
  }

  function saveRuntimeConfig(supabaseUrl, supabaseAnonKey) {
    localStorage.setItem('attrack_cloud_cfg_v1', JSON.stringify({
      supabaseUrl: String(supabaseUrl || '').trim().replace(/\/+$/, ''),
      supabaseAnonKey: String(supabaseAnonKey || '').trim()
    }));
  }

  function isCloudConfigured() {
    const { url, anonKey } = getConfig();
    return Boolean(url && anonKey && /^https?:\/\//i.test(url));
  }

  function loadSession() {
    try {
      return JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) || 'null');
    } catch (e) {
      return null;
    }
  }

  function saveSession(session) {
    if (!session) {
      localStorage.removeItem(AUTH_STORAGE_KEY);
    } else {
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));
    }
  }

  function identifierToAuthEmail(identifier) {
    const raw = String(identifier || '').trim();
    if (raw.includes('@')) return raw.toLowerCase();
    const digits = raw.replace(/\D/g, '');
    if (digits.length < 7) {
      throw new Error('Enter a valid Email address or Phone number (at least 7 digits).');
    }
    // Maps phone numbers cleanly without requiring paid SMS OTP gateways
    return `phone_${digits}@attrack.local`;
  }

  async function apiFetch(path, options = {}) {
    const { url, anonKey } = getConfig();
    if (!url || !anonKey) {
      throw new Error('Cloud sync is not configured yet. Add your free Supabase URL & Key first.');
    }
    const headers = Object.assign({
      apikey: anonKey,
      'Content-Type': 'application/json'
    }, options.headers || {});

    const resp = await fetch(`${url}${path}`, {
      method: options.method || 'GET',
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined
    });

    const text = await resp.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch (e) {}

    if (!resp.ok) {
      const msg = (json && (json.error_description || json.msg || json.message || json.error)) || `Request failed (${resp.status})`;
      throw new Error(msg);
    }
    return json;
  }

  async function signUp(identifier, password, teacherName = '') {
    const cleanId = String(identifier || '').trim();
    if (!cleanId) throw new Error('Please enter your Email or Phone number.');
    if (!password || password.length < 6) throw new Error('Password/PIN must be at least 6 characters.');

    if (!isCloudConfigured()) {
      const localSess = {
        mode: 'local',
        identifier: cleanId,
        teacherName: teacherName.trim() || cleanId,
        signedInAt: new Date().toISOString()
      };
      saveSession(localSess);
      return localSess;
    }

    const authEmail = identifierToAuthEmail(cleanId);
    const data = await apiFetch('/auth/v1/signup', {
      method: 'POST',
      body: {
        email: authEmail,
        password,
        data: { identifier: cleanId, teacher_name: teacherName.trim() }
      }
    });

    if (!data || !data.access_token) {
      throw new Error('Account created! Please check your email to confirm (or disable "Confirm email" in Supabase Auth for instant sign-in).');
    }

    const session = {
      mode: 'cloud',
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      userId: data.user?.id,
      identifier: cleanId,
      teacherName: teacherName.trim() || data.user?.user_metadata?.teacher_name || cleanId,
      signedInAt: new Date().toISOString()
    };
    saveSession(session);
    return session;
  }

  async function signIn(identifier, password) {
    const cleanId = String(identifier || '').trim();
    if (!cleanId) throw new Error('Please enter your Email or Phone number.');
    if (!password || password.length < 6) throw new Error('Enter your Password/PIN (6+ characters).');

    if (!isCloudConfigured()) {
      const localSess = {
        mode: 'local',
        identifier: cleanId,
        teacherName: cleanId,
        signedInAt: new Date().toISOString()
      };
      saveSession(localSess);
      return localSess;
    }

    const authEmail = identifierToAuthEmail(cleanId);
    const data = await apiFetch('/auth/v1/token?grant_type=password', {
      method: 'POST',
      body: { email: authEmail, password }
    });

    const session = {
      mode: 'cloud',
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      userId: data.user?.id,
      identifier: data.user?.user_metadata?.identifier || cleanId,
      teacherName: data.user?.user_metadata?.teacher_name || cleanId,
      signedInAt: new Date().toISOString()
    };
    saveSession(session);
    return session;
  }

  async function refreshAuthIfNeeded(session) {
    if (!session || session.mode !== 'cloud' || !session.refreshToken) return session;
    try {
      const data = await apiFetch('/auth/v1/token?grant_type=refresh_token', {
        method: 'POST',
        body: { refresh_token: session.refreshToken }
      });
      if (data && data.access_token) {
        const updated = {
          ...session,
          accessToken: data.access_token,
          refreshToken: data.refresh_token || session.refreshToken,
          userId: data.user?.id || session.userId
        };
        saveSession(updated);
        return updated;
      }
    } catch (e) {
      // Keep existing session if offline
    }
    return session;
  }

  async function pushToCloud(state) {
    let session = loadSession();
    if (!session || session.mode !== 'cloud' || !isCloudConfigured()) return false;
    if (navigator.onLine === false) return false;

    const payload = {
      user_id: session.userId,
      identifier: session.identifier,
      data: state,
      updated_at: new Date().toISOString()
    };

    try {
      await apiFetch('/rest/v1/attrack_user_data?on_conflict=user_id', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.accessToken}`,
          Prefer: 'resolution=merge-duplicates,return=minimal'
        },
        body: payload
      });
      return true;
    } catch (err) {
      // Try token refresh once if expired
      session = await refreshAuthIfNeeded(session);
      await apiFetch('/rest/v1/attrack_user_data?on_conflict=user_id', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.accessToken}`,
          Prefer: 'resolution=merge-duplicates,return=minimal'
        },
        body: payload
      });
      return true;
    }
  }

  async function pullFromCloud() {
    let session = loadSession();
    if (!session || session.mode !== 'cloud' || !isCloudConfigured()) return null;

    const query = `/rest/v1/attrack_user_data?user_id=eq.${encodeURIComponent(session.userId)}&select=data,updated_at`;
    try {
      const rows = await apiFetch(query, {
        headers: { Authorization: `Bearer ${session.accessToken}` }
      });
      return Array.isArray(rows) && rows.length ? rows[0] : null;
    } catch (err) {
      session = await refreshAuthIfNeeded(session);
      const rows = await apiFetch(query, {
        headers: { Authorization: `Bearer ${session.accessToken}` }
      });
      return Array.isArray(rows) && rows.length ? rows[0] : null;
    }
  }

  function signOut() {
    saveSession(null);
  }

  global.AtTrackCloud = {
    getConfig,
    saveRuntimeConfig,
    isCloudConfigured,
    loadSession,
    signUp,
    signIn,
    pushToCloud,
    pullFromCloud,
    signOut
  };
})(window);
