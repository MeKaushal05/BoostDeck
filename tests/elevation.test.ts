import { describe, expect, it, vi } from 'vitest';

const execFileMock = vi.fn();

vi.mock('node:child_process', () => ({
  execFile: execFileMock,
}));

describe('checkElevationStatus', () => {
  it('reports standard user when net.exe session fails with code 2 on Windows', async () => {
    const origPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { value: 'win32' });
    execFileMock.mockImplementationOnce(
      (_cmd: string, _args: string[], _opts: unknown, cb: (err: unknown) => void) => {
        const err = Object.assign(new Error('Access denied'), { code: 2 });
        cb(err);
      },
    );

    try {
      const { checkElevationStatus } = await import('../src/main/elevation');
      const status = await checkElevationStatus();
      expect(status).toEqual({
        isAdmin: false,
        checkedBy: 'windows-net-session',
      });
    } finally {
      if (origPlatform) Object.defineProperty(process, 'platform', origPlatform);
    }
  });

  it('reports administrator when net.exe session succeeds on Windows', async () => {
    const origPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { value: 'win32' });
    execFileMock.mockImplementationOnce(
      (
        _cmd: string,
        _args: string[],
        _opts: unknown,
        cb: (err: unknown, stdout: string, stderr: string) => void,
      ) => {
        cb(null, 'There are no entries in the list.', '');
      },
    );

    try {
      const { checkElevationStatus } = await import('../src/main/elevation');
      const status = await checkElevationStatus();
      expect(status).toEqual({
        isAdmin: true,
        checkedBy: 'windows-net-session',
      });
    } finally {
      if (origPlatform) Object.defineProperty(process, 'platform', origPlatform);
    }
  });
});
