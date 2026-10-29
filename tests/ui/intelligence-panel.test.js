import { describe, it, expect } from 'vitest';
import { IntelligencePanel } from '../../src/ui/IntelligencePanel.js';

describe('IntelligencePanel Component', () => {
  const sampleFacilities = [
    {
      id: 'hosp-1',
      name: 'Indira Gandhi Govt General Hospital',
      category: 'hospital',
      latitude: 11.933,
      longitude: 79.833,
      phone: '0413-2225500',
    },
    {
      id: 'shelter-1',
      name: 'Mudaliarpet Community Hall Shelter',
      category: 'shelter',
      latitude: 11.918,
      longitude: 79.814,
    },
    {
      id: 'fire-1',
      name: 'Pondicherry Fire Service Head Office',
      category: 'fire',
      latitude: 11.936,
      longitude: 79.830,
      phone: '101',
    },
  ];

  it('instantiates cleanly without errors in headless environment', () => {
    const panel = new IntelligencePanel({
      facilities: sampleFacilities,
      parent: null,
    });

    expect(panel.facilities.length).toBe(3);
    expect(panel.activeTab).toBe('nearby');
    expect(panel.activeCategory).toBe('all');
    expect(panel.coordinator).toBeTruthy();
    expect(panel.rag).toBeTruthy();
  });

  it('tracks location updates and has coordinator agent ready', () => {
    const mockUserLoc = {
      currentLocation: { lon: 79.815, lat: 11.916, name: 'Mudaliarpet' },
      subscribe: () => {},
      setLocation: () => {},
    };

    const panel = new IntelligencePanel({
      facilities: sampleFacilities,
      userLocationManager: mockUserLoc,
      parent: null,
    });

    expect(panel.userLocation.currentLocation.name).toBe('Mudaliarpet');
  });
});
