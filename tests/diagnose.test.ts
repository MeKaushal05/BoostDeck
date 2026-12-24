import { describe, expect, it } from 'vitest';
import {
  computeDriverAgeDays,
  gatherPcHealth,
  normalizeSensorNumber,
} from '../src/main/ops/diagnose/health';
import {
  flushDnsCache,
  getConnectionsForPid,
  isValidHttpsStatusUrl,
  isValidPingHost,
  parseWindowsPingOutput,
  resetWinsockStack,
} from '../src/main/ops/diagnose/network';
import type { ExecRunner } from '../src/main/ops/exec';

describe('Diagnose PC health and missing-sensor handling', () => {
  it('returns null cleanly when sensors are missing or throw errors', async () => {
    const failingExec: ExecRunner = async () => {
      throw new Error('sensor unavailable');
    };
    const health = await gatherPcHealth({
      exec: failingExec,
      readCpuTempFn: async () => null,
      readLoadFn: async () => null,
      readMemFn: async () => null,
      readDrivesFn: async () => [],
      readCpuFn: async () => null,
      readStartupCountFn: async () => null,
    });
    expect(health.cpuTempC).toBeNull();
    expect(health.cpuLoadPct).toBeNull();
    expect(health.ramUsedPct).toBeNull();
    expect(health.gpus).toEqual([]);
    expect(
      health.sensorNotes.some((n) => n.toLowerCase().includes('not available on this pc')),
    ).toBe(true);
    expect(normalizeSensorNumber(-1)).toBeNull();
    expect(normalizeSensorNumber(Number.NaN)).toBeNull();
    expect(computeDriverAgeDays(null)).toBeNull();
  });
});

describe('Diagnose network, ping parsing, status URLs, and fixers', () => {
  it('parses Windows ping replies for min/avg/max, jitter, and loss', () => {
    const stdout = [
      'Pinging 1.1.1.1 with 32 bytes of data:',
      'Reply from 1.1.1.1: bytes=32 time=10ms TTL=56',
      'Reply from 1.1.1.1: bytes=32 time=14ms TTL=56',
      'Request timed out.',
      'Reply from 1.1.1.1: bytes=32 time=12ms TTL=56',
      'Packets: Sent = 4, Received = 3, Lost = 1 (25% loss),',
    ].join('\r\n');
    const parsed = parseWindowsPingOutput('1.1.1.1', stdout, 4);
    expect(parsed.received).toBe(3);
    expect(parsed.lossPct).toBe(25);
    expect(parsed.minMs).toBe(10);
    expect(parsed.maxMs).toBe(14);
    expect(parsed.avgMs).toBe(12);
    // |14-10|=4, |12-14|=2 -> avg jitter 3.0
    expect(parsed.jitterMs).toBe(3);
  });

  it('validates ping hosts and official HTTPS status URLs strictly', () => {
    expect(isValidPingHost('1.1.1.1')).toBe(true);
    expect(isValidPingHost('dns.google')).toBe(true);
    expect(isValidPingHost('-t')).toBe(false);
    expect(isValidPingHost('1.1.1.1;calc')).toBe(false);

    expect(isValidHttpsStatusUrl('https://steamstat.us')).toBe(true);
    expect(isValidHttpsStatusUrl('http://steamstat.us')).toBe(false);
    expect(isValidHttpsStatusUrl('file:///C:/Windows')).toBe(false);
    expect(isValidHttpsStatusUrl('javascript:alert(1)')).toBe(false);
  });

  it('refuses unconfirmed or non-admin Winsock reset and supports DNS flush and local sockets', async () => {
    const mockExec: ExecRunner = async (cmd, args) => {
      if (cmd === 'ipconfig.exe') {
        return {
          command: cmd,
          args,
          stdout: 'Successfully flushed the DNS Resolver Cache.',
          stderr: '',
          exitCode: 0,
          dryRun: false,
          durationMs: 1,
        };
      }
      if (cmd === 'netsh.exe') {
        return {
          command: cmd,
          args,
          stdout: 'Sucessfully reset the Winsock Catalog.',
          stderr: '',
          exitCode: 0,
          dryRun: false,
          durationMs: 1,
        };
      }
      return {
        command: cmd,
        args,
        stdout: JSON.stringify([
          {
            localAddress: '192.168.1.5',
            localPort: 50000,
            remoteAddress: '1.1.1.1',
            remotePort: 443,
            state: 'Established',
          },
        ]),
        stderr: '',
        exitCode: 0,
        dryRun: false,
        durationMs: 1,
      };
    };

    const unconfirmed = await resetWinsockStack({
      confirmed: false,
      isAdmin: true,
      exec: mockExec,
    });
    expect(unconfirmed.ok).toBe(false);
    const nonAdmin = await resetWinsockStack({ confirmed: true, isAdmin: false, exec: mockExec });
    expect(nonAdmin.ok).toBe(false);
    const okReset = await resetWinsockStack({ confirmed: true, isAdmin: true, exec: mockExec });
    expect(okReset.ok).toBe(true);

    const flush = await flushDnsCache(mockExec);
    expect(flush.ok).toBe(true);

    const conns = await getConnectionsForPid(1234, mockExec);
    expect(conns).toHaveLength(1);
    expect(conns[0].remoteAddress).toBe('1.1.1.1');
  });
});
