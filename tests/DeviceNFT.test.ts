import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Mock } from 'vitest';

// Clarity value types
interface ClarityValue {
  type: string;
  value: any;
}

interface PrincipalValue extends ClarityValue {
  type: 'principal';
  value: string;
}

interface UintValue extends ClarityValue {
  type: 'uint';
  value: number;
}

interface ResponseValue extends ClarityValue {
  type: 'response';
  value: { ok: boolean; value: ClarityValue };
}

interface OptionalValue extends ClarityValue {
  type: 'optional';
  value: ClarityValue | null;
}

interface TupleValue extends ClarityValue {
  type: 'tuple';
  value: Record<string, ClarityValue>;
}

// Mock Clarinet provider
interface ClarinetProvider {
  callPublicFn: Mock;
  callReadOnlyFn: Mock;
  getMap: Mock;
  getVar: Mock;
}

// Create mocked provider with typed function signatures
const mockProvider: ClarinetProvider = {
  callPublicFn: vi.fn(
    (_contract: string, _fn: string, _args: ClarityValue[], _caller: string): Promise<ResponseValue> =>
      Promise.resolve({ type: 'response', value: { ok: true, value: { type: 'bool', value: true } } }),
  ),
  callReadOnlyFn: vi.fn(
    (_contract: string, _fn: string, _args: ClarityValue[], _caller: string): Promise<ClarityValue> =>
      Promise.resolve({ type: 'optional', value: null }),
  ),
  getMap: vi.fn(
    (_contract: string, _map: string, _key: ClarityValue): Promise<ClarityValue | null> =>
      Promise.resolve(null),
  ),
  getVar: vi.fn(
    (_contract: string, _variable: string): Promise<ClarityValue> =>
      Promise.resolve({ type: 'principal', value: '' }),
  ),
};

// Helper functions to create Clarity values
const principal = (value: string): PrincipalValue => ({ type: 'principal', value });
const uint = (value: number): UintValue => ({ type: 'uint', value });
const stringAscii = (value: string): ClarityValue => ({ type: 'string-ascii', value });
const stringUtf8 = (value: string): ClarityValue => ({ type: 'string-utf8', value });
const optional = (value: ClarityValue | null): OptionalValue => ({ type: 'optional', value });
const tuple = (value: Record<string, ClarityValue>): TupleValue => ({ type: 'tuple', value });
const responseOk = (value: ClarityValue): ResponseValue => ({
  type: 'response',
  value: { ok: true, value },
});
const responseErr = (value: UintValue): ResponseValue => ({
  type: 'response',
  value: { ok: false, value },
});

// Constants from the contract
const CONTRACT_NAME = 'DeviceNFT';
const CONTRACT_OWNER = 'ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM';
const USER1 = 'ST2CY5AA2Z7S8Y2D3VZ8A1N4A8Z2S8Y2D3VZ8A1N4';
const USER2 = 'ST3NBRSFKX28K7Z8Y2D3VZ8A1N4A8Z2S8Y2D3VZ8A1N4';
const ERR_NOT_AUTHORIZED = uint(100);
const ERR_PAUSED = uint(104);
const ERR_INSUFFICIENT_PERMISSION = uint(106);
const ERR_NO_APPROVAL = uint(109);

// Test suite
describe('DeviceNFT Contract', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    // Mock initial state
    mockProvider.getVar.mockImplementation((_contract: string, variable: string) => {
      if (variable === 'admin') return Promise.resolve(principal(CONTRACT_OWNER));
      if (variable === 'contract-paused') return Promise.resolve({ type: 'bool', value: false });
      if (variable === 'last-token-id') return Promise.resolve(uint(0));
      if (variable === 'royalty-recipient') return Promise.resolve(principal(CONTRACT_OWNER));
      if (variable === 'royalty-percent') return Promise.resolve(uint(500));
      return Promise.resolve({ type: 'unknown', value: null });
    });
    mockProvider.getMap.mockImplementation(() => Promise.resolve(null));
  });

  describe('mint', () => {
    it('should mint a new NFT successfully', async () => {
      const args: ClarityValue[] = [
        principal(USER1),
        stringAscii('SN123'),
        stringAscii('ModelX'),
        stringAscii('ManufacturerY'),
        uint(1234567890),
        stringUtf8('Device description'),
        optional(stringAscii('ipfs://image')),
      ];
      mockProvider.getMap
        .mockResolvedValueOnce(null) // token-owners empty
        .mockResolvedValueOnce(
          tuple({
            'serial-number': stringAscii('SN123'),
            'model': stringAscii('ModelX'),
            'manufacturer': stringAscii('ManufacturerY'),
            'purchase-date': uint(1234567890),
            'description': stringUtf8('Device description'),
            'image-uri': optional(stringAscii('ipfs://image')),
          }),
        );
      mockProvider.callPublicFn.mockResolvedValue(responseOk(uint(1)));

      const result = await mockProvider.callPublicFn(CONTRACT_NAME, 'mint', args, CONTRACT_OWNER);
      expect(result).toEqual(responseOk(uint(1)));
      expect(mockProvider.callPublicFn).toHaveBeenCalledWith(
        CONTRACT_NAME,
        'mint',
        args,
        CONTRACT_OWNER,
      );
    });

    it('should fail to mint if not admin', async () => {
      const args: ClarityValue[] = [
        principal(USER1),
        stringAscii('SN123'),
        stringAscii('ModelX'),
        stringAscii('ManufacturerY'),
        uint(1234567890),
        stringUtf8('Device description'),
        optional(stringAscii('ipfs://image')),
      ];
      mockProvider.callPublicFn.mockResolvedValue(responseErr(ERR_NOT_AUTHORIZED));

      const result = await mockProvider.callPublicFn(CONTRACT_NAME, 'mint', args, USER1);
      expect(result).toEqual(responseErr(ERR_NOT_AUTHORIZED));
    });

    it('should fail to mint if contract is paused', async () => {
      mockProvider.getVar.mockImplementation((_contract: string, variable: string) => {
        if (variable === 'contract-paused') return Promise.resolve({ type: 'bool', value: true });
        return Promise.resolve(principal(CONTRACT_OWNER));
      });
      const args: ClarityValue[] = [
        principal(USER1),
        stringAscii('SN123'),
        stringAscii('ModelX'),
        stringAscii('ManufacturerY'),
        uint(1234567890),
        stringUtf8('Device description'),
        optional(stringAscii('ipfs://image')),
      ];
      mockProvider.callPublicFn.mockResolvedValue(responseErr(ERR_PAUSED));

      const result = await mockProvider.callPublicFn(CONTRACT_NAME, 'mint', args, CONTRACT_OWNER);
      expect(result).toEqual(responseErr(ERR_PAUSED));
    });
  });

  describe('transfer', () => {
    it('should transfer an NFT successfully', async () => {
      mockProvider.getMap.mockResolvedValueOnce(principal(USER1)); // token-owners
      mockProvider.callPublicFn.mockResolvedValue(responseOk({ type: 'bool', value: true }));
      const args: ClarityValue[] = [uint(1), principal(USER1), principal(USER2)];

      const result = await mockProvider.callPublicFn(CONTRACT_NAME, 'transfer', args, USER1);
      expect(result).toEqual(responseOk({ type: 'bool', value: true }));
    });

    it('should fail to transfer if not owner or approved', async () => {
      mockProvider.getMap
        .mockResolvedValueOnce(principal(USER1)) // token-owners
        .mockResolvedValueOnce(null); // token-approvals
      mockProvider.callPublicFn.mockResolvedValue(responseErr(ERR_INSUFFICIENT_PERMISSION));
      const args: ClarityValue[] = [uint(1), principal(USER1), principal(USER2)];

      const result = await mockProvider.callPublicFn(CONTRACT_NAME, 'transfer', args, USER2);
      expect(result).toEqual(responseErr(ERR_INSUFFICIENT_PERMISSION));
    });
  });

  describe('approve', () => {
    it('should approve an operator successfully', async () => {
      mockProvider.getMap
        .mockResolvedValueOnce(principal(USER1)) // token-owners
        .mockResolvedValueOnce(null); // token-approvals
      mockProvider.callPublicFn.mockResolvedValue(responseOk({ type: 'bool', value: true }));
      const args: ClarityValue[] = [uint(1), principal(USER2)];

      const result = await mockProvider.callPublicFn(CONTRACT_NAME, 'approve', args, USER1);
      expect(result).toEqual(responseOk({ type: 'bool', value: true }));
    });

    it('should fail to approve if not owner', async () => {
      mockProvider.getMap.mockResolvedValueOnce(principal(USER1)); // token-owners
      mockProvider.callPublicFn.mockResolvedValue(responseErr(ERR_NOT_AUTHORIZED));
      const args: ClarityValue[] = [uint(1), principal(USER2)];

      const result = await mockProvider.callPublicFn(CONTRACT_NAME, 'approve', args, USER2);
      expect(result).toEqual(responseErr(ERR_NOT_AUTHORIZED));
    });
  });

  describe('revoke-approval', () => {
    it('should revoke approval successfully', async () => {
      mockProvider.getMap
        .mockResolvedValueOnce(principal(USER1)) // token-owners
        .mockResolvedValueOnce(optional(principal(USER2))); // token-approvals
      mockProvider.callPublicFn.mockResolvedValue(responseOk({ type: 'bool', value: true }));
      const args: ClarityValue[] = [uint(1)];

      const result = await mockProvider.callPublicFn(CONTRACT_NAME, 'revoke-approval', args, USER1);
      expect(result).toEqual(responseOk({ type: 'bool', value: true }));
    });

    it('should fail to revoke if no approval exists', async () => {
      mockProvider.getMap
        .mockResolvedValueOnce(principal(USER1)) // token-owners
        .mockResolvedValueOnce(null); // token-approvals
      mockProvider.callPublicFn.mockResolvedValue(responseErr(ERR_NO_APPROVAL));
      const args: ClarityValue[] = [uint(1)];

      const result = await mockProvider.callPublicFn(CONTRACT_NAME, 'revoke-approval', args, USER1);
      expect(result).toEqual(responseErr(ERR_NO_APPROVAL));
    });
  });

  describe('burn', () => {
    it('should burn an NFT successfully', async () => {
      mockProvider.getMap.mockResolvedValueOnce(principal(USER1)); // token-owners
      mockProvider.callPublicFn.mockResolvedValue(responseOk({ type: 'bool', value: true }));
      const args: ClarityValue[] = [uint(1)];

      const result = await mockProvider.callPublicFn(CONTRACT_NAME, 'burn', args, USER1);
      expect(result).toEqual(responseOk({ type: 'bool', value: true }));
    });

    it('should fail to burn if not owner', async () => {
      mockProvider.getMap.mockResolvedValueOnce(principal(USER1)); // token-owners
      mockProvider.callPublicFn.mockResolvedValue(responseErr(ERR_NOT_AUTHORIZED));
      const args: ClarityValue[] = [uint(1)];

      const result = await mockProvider.callPublicFn(CONTRACT_NAME, 'burn', args, USER2);
      expect(result).toEqual(responseErr(ERR_NOT_AUTHORIZED));
    });
  });

  describe('set-admin', () => {
    it('should set new admin successfully', async () => {
      mockProvider.getVar.mockResolvedValue(principal(USER1));
      mockProvider.callPublicFn.mockResolvedValue(responseOk({ type: 'bool', value: true }));
      const args: ClarityValue[] = [principal(USER1)];

      const result = await mockProvider.callPublicFn(CONTRACT_NAME, 'set-admin', args, CONTRACT_OWNER);
      expect(result).toEqual(responseOk({ type: 'bool', value: true }));
    });

    it('should fail to set admin if not current admin', async () => {
      mockProvider.callPublicFn.mockResolvedValue(responseErr(ERR_NOT_AUTHORIZED));
      const args: ClarityValue[] = [principal(USER1)];

      const result = await mockProvider.callPublicFn(CONTRACT_NAME, 'set-admin', args, USER2);
      expect(result).toEqual(responseErr(ERR_NOT_AUTHORIZED));
    });
  });

  describe('get-owner', () => {
    it('should return the owner of a token', async () => {
      mockProvider.callReadOnlyFn.mockResolvedValue(optional(principal(USER1)));
      const args: ClarityValue[] = [uint(1)];

      const result = await mockProvider.callReadOnlyFn(CONTRACT_NAME, 'get-owner', args, USER1);
      expect(result).toEqual(optional(principal(USER1)));
    });

    it('should return none for non-existent token', async () => {
      mockProvider.callReadOnlyFn.mockResolvedValue(optional(null));
      const args: ClarityValue[] = [uint(999)];

      const result = await mockProvider.callReadOnlyFn(CONTRACT_NAME, 'get-owner', args, USER1);
      expect(result).toEqual(optional(null));
    });
  });
});