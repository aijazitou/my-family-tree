/* receives requests and passes them on */
import { cors, reply } from './http.js';
import { signIn, signOut, who } from './auth.js';

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env) });
    const route = req.method + ' ' + new URL(req.url).pathname;
    try {
      if (route === 'POST /auth/google') return await signIn(env, req);
      if (route === 'POST /auth/signout') return await signOut(env, req);
      if (route === 'GET /me') {
        const user = await who(env, req);
        return user ? reply(env, { user }) : reply(env, { error: 'Please sign in.' }, 401);
      }
      return reply(env, { error: 'Not found.' }, 404);
    } catch (e) {
      console.error(e);
      return reply(env, { error: 'Something went wrong. Please try again.' }, 500);
    }
  }
};
