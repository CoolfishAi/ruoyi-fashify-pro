import { describe, expect, it } from 'vitest';
import { buildConfigUpdatePayload } from '@/views/infra/config/payload';

describe('buildConfigUpdatePayload', () => {
  it('omits value when editing a still-hidden config with blank or whitespace input', () => {
    const emptyPayload = buildConfigUpdatePayload(
      {
        id: 1,
        category: 'security',
        name: 'API Secret',
        value: '',
        visible: false,
        remark: 'secret key',
      },
      true
    );
    expect('value' in emptyPayload).toBe(false);
    expect(emptyPayload).toEqual({
      id: 1,
      category: 'security',
      name: 'API Secret',
      visible: false,
      remark: 'secret key',
    });

    const whitespacePayload = buildConfigUpdatePayload(
      {
        id: 2,
        category: 'security',
        name: 'Webhook Token',
        value: '   ',
        visible: false,
        remark: '',
      },
      true
    );
    expect('value' in whitespacePayload).toBe(false);
  });

  it('includes value when editing a hidden config with a new non-blank value', () => {
    const payload = buildConfigUpdatePayload(
      {
        id: 3,
        category: 'security',
        name: 'API Secret',
        value: 'new-secret',
        visible: false,
        remark: 'rotated',
      },
      true
    );
    expect('value' in payload).toBe(true);
    expect(payload.value).toBe('new-secret');
  });

  it('includes value when making a previously hidden config visible', () => {
    const payload = buildConfigUpdatePayload(
      {
        id: 4,
        category: 'system',
        name: 'Flag',
        value: 'enabled',
        visible: true,
        remark: '',
      },
      true
    );
    expect('value' in payload).toBe(true);
    expect(payload.value).toBe('enabled');
  });

  it('always includes value when the config was originally visible', () => {
    const filledPayload = buildConfigUpdatePayload(
      {
        id: 5,
        category: 'account',
        name: '验证码开关',
        value: 'true',
        visible: true,
        remark: 'captcha',
      },
      false
    );
    expect('value' in filledPayload).toBe(true);
    expect(filledPayload.value).toBe('true');

    const hiddenNowEmptyPayload = buildConfigUpdatePayload(
      {
        id: 6,
        category: 'account',
        name: '验证码开关',
        value: '',
        visible: false,
        remark: '',
      },
      false
    );
    expect('value' in hiddenNowEmptyPayload).toBe(true);
    expect(hiddenNowEmptyPayload.value).toBe('');
  });
});
