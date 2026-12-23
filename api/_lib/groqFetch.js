// A fetch wrapper for the Groq provider (createGroq({ fetch: groqFetch })).
// - Sets reasoning_effort "low" on gpt-oss models: fewer tokens per answer, which matters
//   because the free tier allows only ~8,000 tokens per minute per model.
// - Reports the response status through onStatus as soon as it's known, so the chat can switch
//   to another model before anything has been sent to the visitor.

export const groqFetch = (onStatus) => async (url, init = {}) => {
  let options = init;
  if (typeof init.body === 'string') {
    try {
      const body = JSON.parse(init.body);
      if (String(body.model).startsWith('openai/gpt-oss')) body.reasoning_effort = 'low';
      options = { ...init, body: JSON.stringify(body) };
    } catch {
      /* not JSON: send it as it is */
    }
  }
  try {
    const res = await fetch(url, options);
    onStatus(res.status);
    return res;
  } catch (err) {
    onStatus(0);
    throw err;
  }
};
