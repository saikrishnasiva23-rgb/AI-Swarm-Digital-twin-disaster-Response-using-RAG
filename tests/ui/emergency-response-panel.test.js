import { describe, it, expect, vi, beforeEach } from 'vitest';
import { EmergencyResponsePanel } from '../../src/ui/EmergencyResponsePanel.js';

function createMockElement(tagName = 'div') {
  return {
    tagName: tagName.toUpperCase(),
    innerHTML: '',
    textContent: '',
    style: {},
    classList: {
      _classes: new Set(),
      add(c) { this._classes.add(c); },
      remove(c) { this._classes.delete(c); },
      toggle(c) {
        if (this._classes.has(c)) { this._classes.delete(c); return false; }
        this._classes.add(c); return true;
      },
      contains(c) { return this._classes.has(c); },
    },
    children: [],
    firstElementChild: null,
    appendChild(child) {
      this.children.push(child);
      this.firstElementChild = this.children[0];
      return child;
    },
    remove() {},
    setAttribute() {},
    getAttribute() { return null; },
    addEventListener() {},
    querySelector(selector) {
      return createMockElement('div');
    },
    querySelectorAll(selector) {
      return [];
    },
  };
}

describe('EmergencyResponsePanel — Simple Language & Locate on Map', () => {
  let mockViewer;
  let mockEntities;
  let testFacilities;

  beforeEach(() => {
    globalThis.document = {
      createElement: (tag) => createMockElement(tag),
      getElementById: () => null,
      head: { appendChild: vi.fn() },
    };

    mockEntities = {
      _list: [],
      add: vi.fn((opts) => {
        const ent = { ...opts, id: 'ent_' + Math.random() };
        mockEntities._list.push(ent);
        return ent;
      }),
      remove: vi.fn((ent) => {
        mockEntities._list = mockEntities._list.filter((e) => e !== ent);
      }),
    };

    mockViewer = {
      scene: {
        canvas: { addEventListener: vi.fn() },
        requestRender: vi.fn(),
        pickPositionSupported: false,
        globe: { pick: vi.fn() },
      },
      camera: {
        flyTo: vi.fn(),
        getPickRay: vi.fn(),
      },
      entities: mockEntities,
    };

    testFacilities = [
      {
        id: 'hosp1',
        name: 'Indira Gandhi Govt General Hospital',
        category: 'hospital',
        longitude: 79.832,
        latitude: 11.934,
        address: 'Rue Victor Simonel, White Town',
      },
      {
        id: 'fire1',
        name: 'Puducherry Central Fire Station',
        category: 'fire',
        longitude: 79.829,
        latitude: 11.931,
        address: 'Subbarayapillai St, Puducherry',
      },
      {
        id: 'med1',
        name: 'Primary Health Centre Mudaliarpet',
        category: 'medical',
        longitude: 79.815,
        latitude: 11.918,
        address: 'Mudaliarpet Main Road',
      },
      {
        id: 'shelter1',
        name: 'Community Relief Center Gorimedu',
        category: 'shelter',
        longitude: 79.805,
        latitude: 11.962,
        address: 'Gorimedu Ridge Area',
      },
      {
        id: 'rescue1',
        name: 'Oulgaret Rescue and Police Post',
        category: 'rescue',
        longitude: 79.795,
        latitude: 11.945,
        address: 'Oulgaret Main Junction',
      },
      {
        id: 'bad_coords',
        name: 'Auxiliary First Aid Post',
        category: 'medical',
        longitude: NaN,
        latitude: NaN,
        address: 'Unknown coastal outpost',
      },
    ];
  });

  it('renders the emergency response panel with all 5 required headings', () => {
    const parent = createMockElement();
    const panel = new EmergencyResponsePanel({
      viewer: mockViewer,
      facilities: testFacilities,
      parent,
    });

    panel.openForCoordinates(79.832, 11.934);

    expect(panel.root.innerHTML).toContain('Do This First');
    expect(panel.root.innerHTML).toContain('Get Help');
    expect(panel.root.innerHTML).toContain('Supplies Needed');
    expect(panel.root.innerHTML).toContain('Where Should People Go?');
    expect(panel.root.innerHTML).toContain('What to Do Next');
  });

  it('uses simple, everyday English without technical jargon', () => {
    const mockSimulation = {
      evaluateLocationImpact: () => ({
        isAffected: true,
        scenario: 'earthquake',
        tier: 'SEVERE',
        tierLabel: 'Severe Impact Zone',
        severity: 3,
      }),
    };

    const parent = createMockElement();
    const panel = new EmergencyResponsePanel({
      viewer: mockViewer,
      facilities: testFacilities,
      simulation: mockSimulation,
      parent,
    });

    panel.openForCoordinates(79.832, 11.934);
    const content = panel.root.innerHTML;

    // Must contain everyday plain English phrases:
    expect(content).toContain('Keep people away from damaged buildings');
    expect(content).toContain('Help injured people get medical care');
    expect(content).toContain('Check for other dangers');
    expect(content).toContain('Turn off power and gas');

    // Must NOT contain dry technical jargon:
    expect(content).not.toContain('Establish an isolation perimeter');
    expect(content).not.toContain('Prioritize casualty triage');
    expect(content).not.toContain('Identify and mitigate secondary hazards');
  });

  it('provides working Locate on Map functionality and centers camera smoothly', () => {
    const parent = createMockElement();
    const panel = new EmergencyResponsePanel({
      viewer: mockViewer,
      facilities: testFacilities,
      parent,
    });

    panel.openForCoordinates(79.832, 11.934);

    // Call focusFacilityOnMap for Indira Gandhi Hospital
    panel.focusFacilityOnMap(79.832, 11.934, 'Indira Gandhi Govt General Hospital');

    // Camera flyTo must have been called
    expect(mockViewer.camera.flyTo).toHaveBeenCalled();
    const flyOpts = mockViewer.camera.flyTo.mock.calls[0][0];
    expect(flyOpts.destination).toBeDefined();

    // Entity highlight marker must have been created
    expect(panel.currentFocusEntity).not.toBeNull();
    expect(panel.currentFocusEntity.name).toContain('Indira Gandhi Govt General Hospital');
  });

  it('avoids creating duplicate markers when selecting multiple resources', () => {
    const parent = createMockElement();
    const panel = new EmergencyResponsePanel({
      viewer: mockViewer,
      facilities: testFacilities,
      parent,
    });

    panel.openForCoordinates(79.832, 11.934);

    // Locate first resource
    panel.focusFacilityOnMap(79.832, 11.934, 'Hospital A');
    const firstFocusEntity = panel.currentFocusEntity;
    expect(firstFocusEntity).not.toBeNull();

    // Locate second resource
    panel.focusFacilityOnMap(79.829, 11.931, 'Fire Station B');
    const secondFocusEntity = panel.currentFocusEntity;

    // Previous entity must have been removed
    expect(mockEntities.remove).toHaveBeenCalledWith(firstFocusEntity);
    expect(secondFocusEntity).not.toBe(firstFocusEntity);
  });

  it('handles missing or invalid coordinates gracefully without crashing or moving camera', () => {
    const parent = createMockElement();
    const panel = new EmergencyResponsePanel({
      viewer: mockViewer,
      facilities: testFacilities,
      parent,
    });

    panel.openForCoordinates(79.832, 11.934);

    mockViewer.camera.flyTo.mockClear();

    // Attempt to locate resource with NaN coordinates
    panel.focusFacilityOnMap(NaN, NaN, 'Auxiliary First Aid Post');

    // Camera should NOT fly to invalid coordinates
    expect(mockViewer.camera.flyTo).not.toHaveBeenCalled();
  });

  it('includes hospital disclaimer to verify bed capacity via 108', () => {
    const parent = createMockElement();
    const panel = new EmergencyResponsePanel({
      viewer: mockViewer,
      facilities: testFacilities,
      parent,
    });

    panel.openForCoordinates(79.832, 11.934);

    expect(panel.root.innerHTML).toContain('Call 108 first to confirm');
  });

  it('renders the integrated Disaster Help Assistant with suggested question chips', () => {
    const parent = createMockElement();
    const panel = new EmergencyResponsePanel({
      viewer: mockViewer,
      facilities: testFacilities,
      parent,
    });

    panel.openForCoordinates(79.832, 11.934);

    expect(panel.root.innerHTML).toContain('Disaster Help Assistant');
    expect(panel.root.innerHTML).toContain('What should I do first?');
    expect(panel.root.innerHTML).toContain('Someone is injured. What should I do?');
    expect(panel.root.innerHTML).toContain('Where is the nearest hospital?');
    expect(panel.root.innerHTML).toContain('What emergency number should I call?');
    expect(panel.root.innerHTML).toContain('What supplies do we need?');
    expect(panel.root.innerHTML).toContain('How can I reach a safe place?');
    expect(panel.root.innerHTML).toContain('What should I do next?');
  });

  it('processes disaster questions using RAG and provides location-specific grounded answers', async () => {
    const parent = createMockElement();
    const panel = new EmergencyResponsePanel({
      viewer: mockViewer,
      facilities: testFacilities,
      parent,
    });

    panel.openForCoordinates(79.832, 11.934);

    await panel._handleChatSubmit('Someone is injured. What should I do?');

    // History must contain user and assistant messages
    expect(panel.chatMessages.length).toBeGreaterThanOrEqual(2);
    const lastMsg = panel.chatMessages[panel.chatMessages.length - 1];
    expect(lastMsg.sender).toBe('assistant');
    // Must contain first aid and hospital / ambulance references
    expect(lastMsg.text.toLowerCase()).toMatch(/108|bleeding|pressure|hospital|injured/i);
    expect(lastMsg.citations.length).toBeGreaterThan(0);
  });

  it('politely restricts unrelated non-disaster questions to the disaster domain', async () => {
    const parent = createMockElement();
    const panel = new EmergencyResponsePanel({
      viewer: mockViewer,
      facilities: testFacilities,
      parent,
    });

    panel.openForCoordinates(79.832, 11.934);

    await panel._handleChatSubmit('What is the current price of bitcoin?');

    const lastMsg = panel.chatMessages[panel.chatMessages.length - 1];
    expect(lastMsg.sender).toBe('assistant');
    expect(lastMsg.text).toContain('Puducherry Disaster Help Assistant');
    expect(lastMsg.text).toContain('specially designed to help with disaster safety');
  });
});
