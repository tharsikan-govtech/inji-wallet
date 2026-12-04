import {NativeModules} from 'react-native';
import {filterByIds, matchBleRequest, parseBleDcqlQuery} from './bleRequest';

const base =
  'OPENID4VP://connect:?name=OVPMOSIP&key=69dc92a2cc91f02258aa8094d6e2b62877f5b6498924fbaedaaa46af30abb364';
const erlQuery = {
  credentials: [
    {
      id: 'erl_credential_id',
      format: 'ldp_vc',
      meta: {type_values: [['https://example.org/dmt/erl#ERLCredential']]},
    },
  ],
};
const withQuery = (q: string) => `${base}&dcql_query=${q}`;

describe('parseBleDcqlQuery', () => {
  it('reads the URL-encoded DCQL query the ERL verifier appends', () => {
    expect(
      parseBleDcqlQuery(
        withQuery(encodeURIComponent(JSON.stringify(erlQuery))),
      ),
    ).toEqual(erlQuery);
  });

  it.each([
    ['no query (Inji Wallet receiver, older verifiers)', base],
    ['empty', withQuery('')],
    ['not JSON', withQuery('%7Bnope')],
    ['no credentials', withQuery(encodeURIComponent('{"credentials":[]}'))],
    [
      'credential without id/format',
      withQuery(encodeURIComponent('{"credentials":[{"meta":{}}]}')),
    ],
    ['too long', withQuery('a'.repeat(9000))],
    ['undefined uri', undefined],
  ])('returns null (no filtering) when %s', (_label, uri) => {
    expect(parseBleDcqlQuery(uri as any)).toBeNull();
  });
});

describe('matchBleRequest', () => {
  const vc = (id: string, credential: object) =>
    ({
      vcMetadata: {id, format: 'ldp_vc'},
      verifiableCredential: {credential},
    } as any);

  afterEach(() => {
    delete (NativeModules as any).InjiOpenID4VP;
  });

  it('returns the ids the native DCQL matcher reports', async () => {
    const native = {
      getMatchingCredentialsForQuery: jest.fn().mockResolvedValue(
        JSON.stringify({
          queryMatches: {
            erl_credential_id: {
              matchingCredentials: [{credentialId: 'a'}, {credentialId: 'b'}],
            },
          },
        }),
      ),
    };
    (NativeModules as any).InjiOpenID4VP = native;
    const ids = await matchBleRequest(erlQuery, [
      vc('a', {type: ['ERLCredential']}),
      vc('b', {type: ['ERLCredential', 'ERLAuthCodeCredential']}),
      vc('c', {type: ['MOSIPVerifiableCredential']}),
    ]);
    expect(ids).toEqual(new Set(['a', 'b']));
    expect(native.getMatchingCredentialsForQuery).toHaveBeenCalledWith(
      erlQuery,
      expect.arrayContaining([
        {
          format: 'ldp_vc',
          credentialId: 'c',
          credential: {type: ['MOSIPVerifiableCredential']},
        },
      ]),
    );
  });

  it('no match gives an empty set (the screen then offers Reject)', async () => {
    (NativeModules as any).InjiOpenID4VP = {
      getMatchingCredentialsForQuery: jest
        .fn()
        .mockResolvedValue(JSON.stringify({queryMatches: {}})),
    };
    expect(await matchBleRequest(erlQuery, [vc('c', {})])).toEqual(new Set());
  });

  it('returns null (list every card) where the native method is missing or fails', async () => {
    expect(await matchBleRequest(erlQuery, [])).toBeNull();
    (NativeModules as any).InjiOpenID4VP = {
      getMatchingCredentialsForQuery: jest
        .fn()
        .mockRejectedValue(new Error('x')),
    };
    expect(await matchBleRequest(erlQuery, [])).toBeNull();
  });
});

describe('filterByIds', () => {
  const m = (id: string) => ({id} as any);
  it('keeps everything without a request and only matches with one', () => {
    expect(filterByIds([m('a'), m('b')], null)).toHaveLength(2);
    expect(filterByIds([m('a'), m('b')], new Set(['b']))).toEqual([m('b')]);
  });
});
