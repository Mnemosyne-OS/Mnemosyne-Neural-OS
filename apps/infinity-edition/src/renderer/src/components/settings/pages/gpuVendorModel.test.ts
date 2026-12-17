// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * gpuVendorModel — the card the GPU tab names, and the backend it reports.
 */
import { describe, it, expect } from 'vitest';
import { vendorOf, pickCard, loadView, backendLabel } from './gpuVendorModel';

describe('vendorOf', () => {
  it('names the three vendors from what the system reports', () => {
    expect(vendorOf({ model: 'NVIDIA GeForce RTX 4050 Laptop GPU' })).toBe('nvidia');
    expect(vendorOf({ model: 'AMD Radeon RX 7800 XT', vendor: 'Advanced Micro Devices, Inc.' })).toBe('amd');
    expect(vendorOf({ model: 'Radeon 780M Graphics' })).toBe('amd');
    expect(vendorOf({ model: 'Intel(R) Arc(TM) Graphics', vendor: 'Intel Corporation' })).toBe('intel');
    expect(vendorOf({ model: 'Intel(R) UHD Graphics 620' })).toBe('intel');
  });

  it('names nothing it does not recognise', () => {
    expect(vendorOf({ model: 'Microsoft Basic Display Adapter' })).toBeNull();
    expect(vendorOf({})).toBeNull();
  });
});

describe('pickCard', () => {
  it('names the NVIDIA card first: CUDA only exists there', () => {
    const picked = pickCard([{ model: 'Intel(R) Arc(TM) Graphics' }, { model: 'NVIDIA GeForce RTX 4050' }]);
    expect(picked?.vendor).toBe('nvidia');
    expect(picked?.card.model).toBe('NVIDIA GeForce RTX 4050');
  });

  it('names an AMD card before an Intel one', () => {
    expect(pickCard([{ model: 'Intel(R) UHD Graphics' }, { model: 'AMD Radeon RX 6600' }])?.vendor).toBe('amd');
  });

  it('returns null when no card is recognised', () => {
    expect(pickCard([{ model: 'Microsoft Basic Display Adapter' }])).toBeNull();
    expect(pickCard([])).toBeNull();
  });
});

describe('loadView', () => {
  it('reads the backend and the layers the worker reported', () => {
    expect(loadView({ localLoad: { backend: 'vulkan', gpuLayers: 27, totalLayers: 27 } }))
      .toEqual({ kind: 'gpu', backend: 'vulkan', gpuLayers: 27, totalLayers: 27, partial: false });
  });

  it('marks a load that left layers on the CPU as partial', () => {
    expect(loadView({ localLoad: { backend: 'vulkan', gpuLayers: 20, totalLayers: 27 } }))
      .toMatchObject({ kind: 'gpu', partial: true });
  });

  it('keeps unknown layer counts unknown, never zero', () => {
    expect(loadView({ localLoad: { backend: 'cuda', gpuLayers: null, totalLayers: 'x' } }))
      .toEqual({ kind: 'gpu', backend: 'cuda', gpuLayers: null, totalLayers: null, partial: false });
  });

  it('reads a CPU-only load as the CPU', () => {
    expect(loadView({ localLoad: { backend: 'false' } })).toEqual({ kind: 'cpu' });
    expect(loadView({ localLoad: { backend: 'cpu' } })).toEqual({ kind: 'cpu' });
  });

  it('reads a null report as no model loaded', () => {
    expect(loadView({ localLoad: null })).toEqual({ kind: 'none' });
  });

  it('returns null for a status it cannot read, so the tab never claims a backend', () => {
    expect(loadView(null)).toBeNull();
    expect(loadView({})).toBeNull();
    expect(loadView({ localLoad: { gpuLayers: 3 } })).toBeNull();
    expect(loadView({ localLoad: 'vulkan' })).toBeNull();
  });
});

describe('backendLabel', () => {
  it('writes the known backends their usual way and keeps the rest as they came', () => {
    expect(backendLabel('vulkan')).toBe('Vulkan');
    expect(backendLabel('cuda')).toBe('CUDA');
    expect(backendLabel('metal')).toBe('Metal');
    expect(backendLabel('opencl')).toBe('opencl');
  });
});
