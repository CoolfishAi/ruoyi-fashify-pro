import { AppstoreOutlined } from '@ant-design/icons';
import { describe, expect, it } from 'vitest';
import { mapDictColor } from '@/components/DictTag';
import { ICON_PRESETS, resolveMenuIconComponent } from '@/components/MenuIcon';

const SEED_MENU_ICONS = [
  'Setting',
  'Cpu',
  'User',
  'Avatar',
  'Menu',
  'OfficeBuilding',
  'Postcard',
  'Collection',
  'Suitcase',
  'Bell',
  'Connection',
  'Tools',
  'Document',
  'FolderOpened',
  'Timer',
  'MagicStick',
  'Monitor',
] as const;

const CANONICAL_ICON_PRESETS = [
  'Odometer',
  'Setting',
  'User',
  'Avatar',
  'Menu',
  'OfficeBuilding',
  'Postcard',
  'Collection',
  'Suitcase',
  'Bell',
  'Connection',
  'Cpu',
  'Tools',
  'Document',
  'FolderOpened',
  'Timer',
  'MagicStick',
  'Monitor',
  'Grid',
  'List',
  'Key',
  'Lock',
  'DataLine',
  'PieChart',
  'Files',
  'Picture',
  'Upload',
  'Download',
  'Message',
  'ChatDotRound',
  'Search',
  'Star',
  'Promotion',
  'Medal',
  'Link',
] as const;

describe('Task 3 shared components', () => {
  it('ICON_PRESETS contains all 35 canonical keys including all 17 SEED_MENUS icons', () => {
    expect(ICON_PRESETS).toHaveLength(35);
    expect([...ICON_PRESETS]).toEqual([...CANONICAL_ICON_PRESETS]);
    for (const icon of SEED_MENU_ICONS) {
      expect(ICON_PRESETS).toContain(icon);
    }
  });

  it('resolveMenuIconComponent resolves every preset and falls back to AppstoreOutlined', () => {
    for (const name of ICON_PRESETS) {
      const IconComponent = resolveMenuIconComponent(name);
      expect(IconComponent).toBeDefined();
      expect(['function', 'object']).toContain(typeof IconComponent);
    }

    expect(resolveMenuIconComponent('')).toBe(AppstoreOutlined);
    expect(resolveMenuIconComponent(null)).toBe(AppstoreOutlined);
    expect(resolveMenuIconComponent(undefined)).toBe(AppstoreOutlined);
    expect(resolveMenuIconComponent('NonExistentIconKey')).toBe(AppstoreOutlined);
  });

  it('mapDictColor maps canonical Element/backend color types to Antd Tag colors', () => {
    expect(mapDictColor('primary')).toBe('processing');
    expect(mapDictColor('success')).toBe('success');
    expect(mapDictColor('warning')).toBe('warning');
    expect(mapDictColor('danger')).toBe('error');
    expect(mapDictColor('info')).toBe('default');
    expect(mapDictColor('unknown')).toBe('default');
    expect(mapDictColor('')).toBe('default');
    expect(mapDictColor(undefined)).toBe('default');
  });
});
