import {NativeModules} from 'react-native';
import {VC} from '../../machines/VerifiableCredential/VCMetaMachine/vc';
import {VCMetadata} from '../VCMetadata';

/**
 * BLE (Tuvali) share with a request. Tuvali has no request channel, so the ERL verifier app puts its DCQL query (the same one an
 * online OpenID4VP request carries) in the connection QR as an extra parameter:
 *   OPENID4VP://connect:?name=OVPMOSIP&key=<hex>&dcql_query=<URL-encoded JSON>
 * Tuvali reads only `name` and `key`. The wallet uses `dcql_query` to list only the cards the verifier asked for. A QR without it
 * (Inji Wallet's own receiver, older verifiers) keeps the old behaviour: every card is listed.
 */
export const BLE_DCQL_PARAM = 'dcql_query';
const MAX_QUERY_LENGTH = 8000;

export interface BleDcqlQuery {
  credentials: Array<{id: string; format: string; meta?: object}>;
  credential_sets?: unknown[];
}

/** The DCQL query in a BLE connection link, or null when there is none or it is malformed (then nothing is filtered). */
export function parseBleDcqlQuery(
  uri: string | undefined,
): BleDcqlQuery | null {
  if (!uri) return null;
  const query = uri.split('?').slice(1).join('?');
  for (const pair of query.split('&')) {
    const eq = pair.indexOf('=');
    if (eq < 0 || pair.slice(0, eq) !== BLE_DCQL_PARAM) continue;
    const raw = pair.slice(eq + 1);
    if (raw.length === 0 || raw.length > MAX_QUERY_LENGTH) return null;
    try {
      const parsed = JSON.parse(decodeURIComponent(raw));
      const valid =
        parsed &&
        Array.isArray(parsed.credentials) &&
        parsed.credentials.length > 0 &&
        parsed.credentials.every(
          (c: any) =>
            c && typeof c.id === 'string' && typeof c.format === 'string',
        );
      return valid ? (parsed as BleDcqlQuery) : null;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Ids (vcMetadata.id) of the cards that satisfy any credential query of [dcqlQuery], using the same DCQL matcher as online VP
 * sharing (inji-openid4vp: format, expanded JSON-LD types, vct, claims). Returns null when matching isn't available on this
 * platform (iOS) or fails, in which case the caller lists every card and the verifier still rejects a card it didn't ask for.
 */
export async function matchBleRequest(
  dcqlQuery: BleDcqlQuery,
  vcs: VC[],
): Promise<Set<string> | null> {
  const native = NativeModules.InjiOpenID4VP;
  if (!native?.getMatchingCredentialsForQuery) return null;
  try {
    const credentials = vcs.map(vc => ({
      format: vc.vcMetadata.format,
      credentialId: vc.vcMetadata.id,
      credential: (vc.verifiableCredential as any)?.credential,
    }));
    const result = JSON.parse(
      await native.getMatchingCredentialsForQuery(dcqlQuery, credentials),
    );
    const ids = new Set<string>();
    Object.values(result?.queryMatches ?? {}).forEach((match: any) => {
      (match?.matchingCredentials ?? []).forEach((m: any) => {
        if (m?.credentialId) ids.add(m.credentialId);
      });
    });
    return ids;
  } catch (e) {
    console.warn('BLE request: DCQL matching failed, listing every card', e);
    return null;
  }
}

/** The metadata of the cards to list: all of them without a request, the matching ones with one. */
export function filterByIds(
  metadata: VCMetadata[],
  ids: Set<string> | null,
): VCMetadata[] {
  return ids == null ? metadata : metadata.filter(m => ids.has(m.id));
}
