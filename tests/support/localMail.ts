type LocalMailConfig = { url: string; mailUrl: string };

function localURL(value: string) {
  const url = new URL(value);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    url.username ||
    url.password
  )
    throw new Error('Email fixtures require local endpoints without credentials.');
  return url;
}

/** Read the delivered link without following it or logging its single-use credentials. */
export async function localSignInLink(config: LocalMailConfig, email: string, appOrigin: string) {
  const api = localURL(config.url);
  const mailbox = localURL(config.mailUrl);
  const app = localURL(appOrigin);
  for (let attempt = 0; attempt < 50; attempt++) {
    const response = await fetch(new URL('/api/v1/messages', mailbox), {
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error('Could not read the local test mailbox.');
    const inbox = await response.json();
    const message = inbox.messages.find((item: { To?: { Address: string }[] }) =>
      item.To?.some((to) => to.Address === email),
    );
    if (message) {
      const response = await fetch(
        new URL(`/api/v1/message/${encodeURIComponent(message.ID)}`, mailbox),
        { signal: AbortSignal.timeout(5000) },
      );
      if (!response.ok) throw new Error('Could not read the local sign-in message.');
      const mail = await response.json();
      const href = mail.HTML.match(/href="([^"]*\/auth\/v1\/verify[^\"]*)"/)?.[1]?.replaceAll(
        '&amp;',
        '&',
      );
      if (!href) throw new Error('The local email did not contain a sign-in link.');
      const link = new URL(href);
      const redirect = link.searchParams.get('redirect_to');
      if (
        link.origin !== api.origin ||
        link.pathname !== '/auth/v1/verify' ||
        link.username ||
        link.password ||
        !redirect ||
        localURL(redirect).origin !== app.origin
      )
        throw new Error(
          'The test sign-in link must use the configured local Auth and app origins.',
        );
      return link.href;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('The local sign-in email was not delivered.');
}
