import MailComposer from 'nodemailer/lib/mail-composer/index.js';
import type { SendMailOptions } from 'nodemailer';

const tokenUrl = 'https://oauth2.googleapis.com/token';
const sendUrl = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';

export type GmailApiConfig = {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
};

export class GmailApiHttpError extends Error {
  constructor(readonly status: number) {
    super(`GMAIL_${status}`);
    this.name = 'GmailApiHttpError';
  }
}

export class GmailApiTokenError extends Error {
  constructor(reason: string | number) {
    super(`GMAIL_TOKEN_${reason}`);
    this.name = 'GmailApiTokenError';
  }
}

export class GmailApiSendUncertainError extends Error {
  constructor() {
    super('GMAIL_SEND_UNCERTAIN');
    this.name = 'GmailApiSendUncertainError';
  }
}

type TokenResponse = {
  access_token?: unknown;
  expires_in?: unknown;
};

function isSuccessful(status: number) {
  return status >= 200 && status < 300;
}

function composeMessage(options: SendMailOptions) {
  return new Promise<Buffer>((resolve, reject) => {
    new MailComposer(options).compile().build((error, message) => {
      if (error) reject(error);
      else resolve(message);
    });
  });
}

export class GmailApi {
  private accessToken?: string;
  private accessTokenExpiresAt = 0;

  constructor(private readonly config: GmailApiConfig) {}

  async getAccessToken() {
    if (this.accessToken && Date.now() < this.accessTokenExpiresAt) return this.accessToken;
    return this.fetchAccessToken();
  }

  async send(options: SendMailOptions) {
    const raw = (await composeMessage(options)).toString('base64url');
    let token = await this.getAccessToken();

    for (let attempt = 0; attempt < 2; attempt++) {
      let response: Response;
      try {
        response = await fetch(sendUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ raw }),
          signal: AbortSignal.timeout(20000),
        });
      } catch {
        throw new GmailApiSendUncertainError();
      }

      if (response.status === 401 && attempt === 0) {
        this.accessToken = undefined;
        this.accessTokenExpiresAt = 0;
        token = await this.fetchAccessToken();
        continue;
      }
      if (!isSuccessful(response.status)) throw new GmailApiHttpError(response.status);
      return;
    }
  }

  private async fetchAccessToken() {
    let response: Response;
    try {
      response = await fetch(tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: this.config.clientId,
          client_secret: this.config.clientSecret,
          refresh_token: this.config.refreshToken,
          grant_type: 'refresh_token',
        }),
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      throw new GmailApiTokenError('UNREACHABLE');
    }
    if (!isSuccessful(response.status)) throw new GmailApiTokenError(response.status);

    let data: TokenResponse;
    try {
      data = (await response.json()) as TokenResponse;
    } catch {
      throw new GmailApiTokenError('INVALID');
    }
    const accessToken = typeof data.access_token === 'string' ? data.access_token : '';
    const expiresIn = Number(data.expires_in);
    if (!accessToken || !Number.isFinite(expiresIn)) throw new GmailApiTokenError('INVALID');

    this.accessToken = accessToken;
    this.accessTokenExpiresAt = Date.now() + Math.max(0, expiresIn * 1000 - 60000);
    return accessToken;
  }
}
