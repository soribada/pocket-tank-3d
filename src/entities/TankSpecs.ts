export type TankId =
  | 'titan_k9'
  | 'mole_breaker'
  | 'hydra_mlrs'
  | 'phantom_stealth'
  | 'frost_warden'
  | 'volt_tesla'
  | 'goliath_siege'
  | 'valkyrie_hover';

export type TerrainConceptId =
  | 'emerald_highlands'
  | 'red_canyon'
  | 'volcanic_caldera'
  | 'arctic_glacier'
  | 'sky_bridge';

export interface TerrainConceptSpec {
  id: TerrainConceptId;
  icon: string;
  name: string;
  subtitle: string;
  waterLabel: string;
  isLava: boolean;
}

export const TERRAIN_CONCEPTS: TerrainConceptSpec[] = [
  {
    id: 'emerald_highlands',
    icon: '🌿',
    name: '에메랄드 고원',
    subtitle: '초원 능선과 침엽수림, 화강암 절벽이 어우러진 표준 전술 지형',
    waterLabel: '에메랄드 해협',
    isLava: false,
  },
  {
    id: 'red_canyon',
    icon: '🏜️',
    name: '붉은 사막 협곡',
    subtitle: '계단식 붉은 사암 메사(Mesa) 고원과 깊은 협곡이 대치하는 사막 전장',
    waterLabel: '협곡 오아시스',
    isLava: false,
  },
  {
    id: 'volcanic_caldera',
    icon: '🌋',
    name: '볼케이노 화산지대',
    subtitle: '현무암 분화구와 적열 마그마 암반, 하단 용암 바다가 끓어오르는 격전지',
    waterLabel: '마그마 용암해',
    isLava: true,
  },
  {
    id: 'arctic_glacier',
    icon: '🧊',
    name: '극지 빙하 요새',
    subtitle: '만년설 빙하 단구와 반투명 얼음 수정 기둥이 솟아 있는 북극해 전장',
    waterLabel: '극지 빙하해',
    isLava: false,
  },
  {
    id: 'sky_bridge',
    icon: '🌉',
    name: '스카이 브릿지 요새',
    subtitle: '양측 콘크리트 벙커 고원을 얇은 중앙 교량이 연결해 번지 전략이 극대화된 요새',
    waterLabel: '심해 해구',
    isLava: false,
  },
];

export type WeaponBehavior =
  | 'standard_ap'       // 타이탄 W1: 철갑 포탄 (고속 회전 안정익 철갑탄)
  | 'spread_3'          // 타이탄 W2: 3연발 확산탄 (부채꼴 3연사)
  | 'mega_he'           // 타이탄 W3: 초대형 고폭탄 (2단 충격파 돔 폭발)
  | 'drill_dig'         // 몰 브레이커 W1: 미니 드릴탄 (착탄 후 3단 회전 굴착 액션 + 공중 수직 급강하 액션)
  | 'quake_cascade'     // 몰 브레이커 W2: 초대형 지진 폭탄 (3연쇄 지진파 분화구)
  | 'shockwave_push'    // 몰 브레이커 W3: 충격파 밀치기탄 (압축 공압 넉백 번지 유도)
  | 'twin_rocket'       // 하이드라 W1: 쌍발 로켓 (2발 연속 부스터 타격)
  | 'meteor_split_5'    // 하이드라 W2: 유성우 분열탄 (공중 액션/정점 5발 분리 폭격)
  | 'napalm_burn'       // 하이드라 W3: 고폭 네이팜탄 (지속 화염 장판)
  | 'plasma_low_wind'   // 팬텀 W1: 플라즈마 볼트 (전자기 링 트레일 + 바람 80% 무시)
  | 'ricochet_2'        // 팬텀 W2: 바운스탄 (지형 2회 탄성 반사 디스크)
  | 'orbital_laser'     // 팬텀 W3: 오비탈 레이저 (공중 액션/착탄 좌표 수직 위성 레이저 포격)
  | 'cryo_slow'         // 프로스트 W1: 냉기 포탄 (빙결 결정 파편 + 반동 감속)
  | 'freeze_jitter'     // 프로스트 W2: 빙결 장판탄 (얼음 스파이크 링 + 상대 다음 턴 조준 흔들림)
  | 'icicle_rain_3'     // 프로스트 W3: 고드름 폭격 (상공 한기 포털 3연속 대형 얼음창 강하)
  | 'arc_homing'        // 볼트 테슬라 W1: 아크 번개탄 (볼 라이트닝 구체 + 근접 실시간 전기 유도)
  | 'emp_seal'          // 볼트 테슬라 W2: EMP 교란탄 (전자기 펄스 돔 + 특수무기 1턴 봉인)
  | 'thunder_synergy'   // 볼트 테슬라 W3: 벼락 유도탄 (다중 분기 낙뢰 + 폭우/눈보라 1.3배)
  | 'siege_hop'         // 골리앗 시즈 W1: 중력 도약탄 (1차 착탄 폭발 후 전방 도약 2차 폭발)
  | 'carpet_cluster_6'  // 골리앗 시즈 W2: 집속 융단폭탄 (공중 액션/정점 6발 연속 융단 투하)
  | 'bunker_buster'     // 골리앗 시즈 W3: 벙커버스터 핵구탄 (지층 심부 관통 지연 버섯구름 대폭발)
  | 'laser_dive'        // 발키리 호버 W1: 레이저 유도탄 (공중 액션/정점 적 락온 초고속 직선 급강하)
  | 'blackhole_pull'    // 발키리 호버 W2: 블랙홀 인력탄 (중력장 흡인 끌어당김 후 공간 붕괴 폭발)
  | 'valkyrie_airstrike'; // 발키리 호버 W3: 발키리 편대 공습 (전술 스텔스기 횡단 비행 + 4연속 폭격)

export type WarheadVisualType =
  | 'ap_shell'
  | 'drill_head'
  | 'rocket_pod'
  | 'plasma_bolt'
  | 'bounce_disc'
  | 'cryo_crystal'
  | 'tesla_orb'
  | 'heavy_siege'
  | 'guided_fin'
  | 'graviton_core';

export interface WeaponSpec {
  id: string;
  slot: 1 | 2 | 3;
  slotLabel: string;
  name: string;
  shortTag: string;
  actionLabel?: string; // 비행 중 유저가 SPACE / 액션 버튼으로 즉시 발동 가능한 컨셉 액션 명칭
  description: string;
  maxAmmo: number; // -1 = 무제한
  damage: number;
  blastRadius: number; // 월드 미터 단위 (전장 폭 100m = 1000px)
  craterDepth: number; // 지형 파괴 깊이 배율
  knockback: number;   // 탱크 물리 밀치기 강도 (음수면 중심으로 흡인)
  windFactor: number;  // 바람 영향 배율 (기본 1.0, 플라즈마 0.2)
  speedScale: number;  // 초기 탄속 보정
  color: string;
  warheadVisual: WarheadVisualType;
  behavior: WeaponBehavior;
}

export interface TankStats {
  firepower: number;   // 화력
  destruction: number; // 파괴
  health: number;      // 체력
  precision: number;   // 정밀
}

export interface TankSpec {
  id: TankId;
  index: number;
  code: string;
  name: string;
  classTitle: string;
  concept: string;
  stats: TankStats;
  maxHp: number;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  camoPattern:
    | 'nato'
    | 'industrial'
    | 'digital_olive'
    | 'stealth_carbon'
    | 'arctic'
    | 'tesla_gunmetal'
    | 'siege_khaki'
    | 'valkyrie_aero';
  weapons: [WeaponSpec, WeaponSpec, WeaponSpec];
}

export interface CamoSkinOption {
  id: string;
  name: string;
  tintPrimary?: string;
  tintSecondary?: string;
  tintAccent?: string;
}

export interface TrailOption {
  id: 'standard' | 'gold' | 'crimson' | 'arc' | 'starlight';
  name: string;
  colorHex: string;
}

export const CAMO_SKINS: CamoSkinOption[] = [
  { id: 'default', name: '밀리터리 표준 위장' },
  { id: 'desert_storm', name: '사막 스톰 위장', tintPrimary: '#b59a6a', tintSecondary: '#78623f', tintAccent: '#f59e0b' },
  { id: 'arctic_wolf', name: '설원 화이트 위장', tintPrimary: '#cbd5e1', tintSecondary: '#64748b', tintAccent: '#38bdf8' },
  { id: 'night_ops', name: '야간 특수전 블랙', tintPrimary: '#1e293b', tintSecondary: '#0f172a', tintAccent: '#f4a62a' },
  { id: 'raptor_olive', name: '다이노 랩터 스트라이프', tintPrimary: '#3f6212', tintSecondary: '#1a2e05', tintAccent: '#ef4444' },
];

export const TRAIL_OPTIONS: TrailOption[] = [
  { id: 'standard', name: '표준 전술 화염', colorHex: '#f59e0b' },
  { id: 'gold', name: '황금 플레어', colorHex: '#fde047' },
  { id: 'crimson', name: '크림슨 블레이즈', colorHex: '#ef4444' },
  { id: 'arc', name: '블루 아크 스파크', colorHex: '#38bdf8' },
  { id: 'starlight', name: '에메랄드 트레이서', colorHex: '#34d399' },
];

export const TANK_SPECS: TankSpec[] = [
  {
    id: 'titan_k9',
    index: 1,
    code: 'MBT-01',
    name: '타이탄 K-9',
    classTitle: '현대 주력전차 (MBT)',
    concept: '경사 복합 장갑과 장포신 120mm 활강포, 상부 기관총·연막탄 발사기를 갖춘 올라운드 주력전차',
    stats: { firepower: 80, destruction: 70, health: 90, precision: 80 },
    maxHp: 290,
    primaryColor: '#4e613d',
    secondaryColor: '#2d3924',
    accentColor: '#e09f3e',
    camoPattern: 'nato',
    weapons: [
      {
        id: 'titan_w1',
        slot: 1,
        slotLabel: '무제한',
        name: '철갑 포탄',
        shortTag: '안정익 직격탄',
        description: '회전 안정익이 장착된 주력 철갑 고폭탄으로 균형 잡힌 탄도와 높은 직격 화력을 자랑합니다.',
        maxAmmo: -1,
        damage: 46,
        blastRadius: 4.4,
        craterDepth: 1.0,
        knockback: 2.2,
        windFactor: 1.0,
        speedScale: 1.0,
        color: '#f59e0b',
        warheadVisual: 'ap_shell',
        behavior: 'standard_ap',
      },
      {
        id: 'titan_w2',
        slot: 2,
        slotLabel: '특수 · 3발',
        name: '3연발 확산탄',
        shortTag: '부채꼴 3연사',
        description: '부채꼴 각도로 3발의 철갑탄을 동시에 투사하여 조준 오차를 보정하고 넓은 구역을 타격합니다.',
        maxAmmo: 3,
        damage: 25,
        blastRadius: 3.5,
        craterDepth: 0.85,
        knockback: 1.6,
        windFactor: 1.0,
        speedScale: 1.0,
        color: '#fbbf24',
        warheadVisual: 'ap_shell',
        behavior: 'spread_3',
      },
      {
        id: 'titan_w3',
        slot: 3,
        slotLabel: '필살 · 1발',
        name: '초대형 고폭탄',
        shortTag: '광역 열압력 폭발',
        actionLabel: '공중 열압력 기폭',
        description: '거대한 이중 열압력 충격파 돔을 일으키며 지형을 깊게 파내고 치명적인 광역 피해를 입힙니다.',
        maxAmmo: 1,
        damage: 80,
        blastRadius: 7.8,
        craterDepth: 1.45,
        knockback: 5.2,
        windFactor: 1.05,
        speedScale: 0.96,
        color: '#ef4444',
        warheadVisual: 'heavy_siege',
        behavior: 'mega_he',
      },
    ],
  },
  {
    id: 'mole_breaker',
    index: 2,
    code: 'ENG-02',
    name: '몰 브레이커',
    classTitle: '공병 돌격전차',
    concept: '전면 회전 텅스텐 굴착 드릴과 도저 블레이드로 지층을 다단 붕괴시켜 번지(낙사)를 유도하는 파괴 전차',
    stats: { firepower: 70, destruction: 98, health: 95, precision: 60 },
    maxHp: 315,
    primaryColor: '#c2811d',
    secondaryColor: '#374151',
    accentColor: '#facc15',
    camoPattern: 'industrial',
    weapons: [
      {
        id: 'mole_w1',
        slot: 1,
        slotLabel: '무제한',
        name: '미니 드릴탄',
        shortTag: '3단 회전 굴착 액션',
        actionLabel: '수직 급강하 굴착',
        description: '고속 회전하는 드릴 탄두가 착탄 후 지면을 3단계로 연속 파고들며 적 발밑 절벽을 깎아냅니다.',
        maxAmmo: -1,
        damage: 40,
        blastRadius: 4.6,
        craterDepth: 1.75,
        knockback: 2.4,
        windFactor: 1.0,
        speedScale: 0.98,
        color: '#facc15',
        warheadVisual: 'drill_head',
        behavior: 'drill_dig',
      },
      {
        id: 'mole_w2',
        slot: 2,
        slotLabel: '특수 · 3발',
        name: '초대형 지진 폭탄',
        shortTag: '3연쇄 지진 분화구',
        description: '착탄 지점을 중심으로 좌우 3단 연쇄 지진 충격파를 일으켜 거대한 협곡형 분화구를 형성합니다.',
        maxAmmo: 3,
        damage: 56,
        blastRadius: 8.4,
        craterDepth: 1.85,
        knockback: 4.2,
        windFactor: 1.08,
        speedScale: 0.94,
        color: '#d97706',
        warheadVisual: 'drill_head',
        behavior: 'quake_cascade',
      },
      {
        id: 'mole_w3',
        slot: 3,
        slotLabel: '필살 · 2발',
        name: '충격파 밀치기탄',
        shortTag: '강력 넉백 · 번지',
        description: '압축 공압 링 웨이브를 폭발시켜 적 전차를 절벽과 수면 밖으로 멀리 날려버립니다.',
        maxAmmo: 2,
        damage: 38,
        blastRadius: 6.8,
        craterDepth: 1.25,
        knockback: 13.5,
        windFactor: 1.0,
        speedScale: 1.02,
        color: '#38bdf8',
        warheadVisual: 'heavy_siege',
        behavior: 'shockwave_push',
      },
    ],
  },
  {
    id: 'hydra_mlrs',
    index: 3,
    code: 'MLR-03',
    name: '하이드라 MLRS',
    classTitle: '다연장 로켓포 차량',
    concept: '9연장 아머드 로켓 포드와 회전 대공 탐색 레이더로 압도적인 화력망을 펼치는 다연장 포병 차량',
    stats: { firepower: 92, destruction: 75, health: 65, precision: 72 },
    maxHp: 250,
    primaryColor: '#566647',
    secondaryColor: '#2c3527',
    accentColor: '#f97316',
    camoPattern: 'digital_olive',
    weapons: [
      {
        id: 'hydra_w1',
        slot: 1,
        slotLabel: '무제한',
        name: '쌍발 로켓',
        shortTag: '2연속 부스터 타격',
        description: '화염 부스터를 분사하는 로켓 2발을 시간차 연속 발사하여 1차 장갑 파쇄 후 2차 직격타를 꽂습니다.',
        maxAmmo: -1,
        damage: 28,
        blastRadius: 3.8,
        craterDepth: 0.9,
        knockback: 1.8,
        windFactor: 1.08,
        speedScale: 1.02,
        color: '#fb923c',
        warheadVisual: 'rocket_pod',
        behavior: 'twin_rocket',
      },
      {
        id: 'hydra_w2',
        slot: 2,
        slotLabel: '특수 · 3발',
        name: '유성우 분열탄',
        shortTag: '공중 5발 분리 폭격',
        actionLabel: '즉시 5연발 분리',
        description: '포물선 정점(또는 액션 발동 즉시)에서 5발의 자탄 로켓으로 분리되어 광범위 융단 폭격을 가합니다.',
        maxAmmo: 3,
        damage: 21,
        blastRadius: 3.3,
        craterDepth: 0.8,
        knockback: 1.5,
        windFactor: 1.05,
        speedScale: 1.0,
        color: '#f97316',
        warheadVisual: 'rocket_pod',
        behavior: 'meteor_split_5',
      },
      {
        id: 'hydra_w3',
        slot: 3,
        slotLabel: '필살 · 1발',
        name: '고폭 네이팜탄',
        shortTag: '지속 소이 화염지대',
        description: '착탄 일대에 고열 소이 네이팜 화염 장판을 펼쳐 폭발 피해와 함께 2회 연속 화염 피해를 입힙니다.',
        maxAmmo: 1,
        damage: 58,
        blastRadius: 6.4,
        craterDepth: 1.0,
        knockback: 2.6,
        windFactor: 1.0,
        speedScale: 0.98,
        color: '#ef4444',
        warheadVisual: 'rocket_pod',
        behavior: 'napalm_burn',
      },
    ],
  },
  {
    id: 'phantom_stealth',
    index: 4,
    code: 'STL-04',
    name: '팬텀 스텔스',
    classTitle: '스텔스 전자기 레일건 전차',
    concept: '다면체 스텔스 복합 장갑과 트윈 레일건 가속 코일로 강풍 속에서도 초정밀 타격을 수행하는 미래 전차',
    stats: { firepower: 88, destruction: 50, health: 60, precision: 98 },
    maxHp: 240,
    primaryColor: '#283545',
    secondaryColor: '#121922',
    accentColor: '#38bdf8',
    camoPattern: 'stealth_carbon',
    weapons: [
      {
        id: 'phantom_w1',
        slot: 1,
        slotLabel: '무제한',
        name: '플라즈마 볼트',
        shortTag: '바람 80% 무시',
        description: '전자기 링 파동을 남기는 초고속 플라즈마 탄체로 돌풍과 눈보라 바람을 80% 무시하고 직격합니다.',
        maxAmmo: -1,
        damage: 49,
        blastRadius: 3.6,
        craterDepth: 0.78,
        knockback: 2.0,
        windFactor: 0.2,
        speedScale: 1.14,
        color: '#38bdf8',
        warheadVisual: 'plasma_bolt',
        behavior: 'plasma_low_wind',
      },
      {
        id: 'phantom_w2',
        slot: 2,
        slotLabel: '특수 · 3발',
        name: '바운스탄',
        shortTag: '지형 2회 탄성 반사',
        description: '회전 에너지 디스크 탄체가 지형 경사면을 2회 도탄하며 엄폐물 뒤 적에게 파고든 뒤 폭발합니다.',
        maxAmmo: 3,
        damage: 58,
        blastRadius: 4.5,
        craterDepth: 0.9,
        knockback: 3.2,
        windFactor: 0.6,
        speedScale: 1.04,
        color: '#22d3ee',
        warheadVisual: 'bounce_disc',
        behavior: 'ricochet_2',
      },
      {
        id: 'phantom_w3',
        slot: 3,
        slotLabel: '필살 · 1발',
        name: '오비탈 레이저',
        shortTag: '수직 위성 레이저',
        actionLabel: '즉시 수직 위성포격',
        description: '비콘 위치(또는 비행 중 액션 발동 좌표 바로 아래)로 궤도 위성 고출력 수직 레이저 빔을 내리꽂습니다.',
        maxAmmo: 1,
        damage: 84,
        blastRadius: 5.5,
        craterDepth: 1.5,
        knockback: 3.5,
        windFactor: 0.35,
        speedScale: 1.05,
        color: '#7dd3fc',
        warheadVisual: 'plasma_bolt',
        behavior: 'orbital_laser',
      },
    ],
  },
  {
    id: 'frost_warden',
    index: 5,
    code: 'CRY-05',
    name: '프로스트 워든',
    classTitle: '설원 극저온 중전차',
    concept: '후방 액체질소 냉각 실린더와 이중 극저온 캐논으로 적의 조준 계기와 전장을 얼려버리는 중장갑 전차',
    stats: { firepower: 72, destruction: 65, health: 92, precision: 78 },
    maxHp: 305,
    primaryColor: '#8ea5bc',
    secondaryColor: '#455769',
    accentColor: '#67e8f9',
    camoPattern: 'arctic',
    weapons: [
      {
        id: 'frost_w1',
        slot: 1,
        slotLabel: '무제한',
        name: '냉기 포탄',
        shortTag: '극저온 결정 파편',
        description: '빙결 크리스탈 탄두가 착탄과 함께 한기 결정을 흩뿌리며 안정적인 피해와 감속 충격을 가합니다.',
        maxAmmo: -1,
        damage: 45,
        blastRadius: 4.3,
        craterDepth: 0.95,
        knockback: 2.8,
        windFactor: 0.95,
        speedScale: 1.0,
        color: '#67e8f9',
        warheadVisual: 'cryo_crystal',
        behavior: 'cryo_slow',
      },
      {
        id: 'frost_w2',
        slot: 2,
        slotLabel: '특수 · 3발',
        name: '빙결 장판탄',
        shortTag: '상대 조준 흔들림',
        description: '얼음 스파이크 결정 링을 생성하여 피격된 상대의 다음 턴 파워·각도 조준이 흔들리게 만듭니다.',
        maxAmmo: 3,
        damage: 38,
        blastRadius: 5.8,
        craterDepth: 0.85,
        knockback: 1.8,
        windFactor: 0.95,
        speedScale: 1.0,
        color: '#38bdf8',
        warheadVisual: 'cryo_crystal',
        behavior: 'freeze_jitter',
      },
      {
        id: 'frost_w3',
        slot: 3,
        slotLabel: '필살 · 1발',
        name: '고드름 폭격',
        shortTag: '상공 3연속 얼음창',
        actionLabel: '즉시 고드름 소환',
        description: '목표 상공에 극저온 한기 포털을 열어 거대한 3D 얼음 창 3개를 연속으로 수직 낙하시킵니다.',
        maxAmmo: 1,
        damage: 30,
        blastRadius: 4.1,
        craterDepth: 1.1,
        knockback: 2.5,
        windFactor: 0.9,
        speedScale: 1.0,
        color: '#a5f3fc',
        warheadVisual: 'cryo_crystal',
        behavior: 'icicle_rain_3',
      },
    ],
  },
  {
    id: 'volt_tesla',
    index: 6,
    code: 'ARC-06',
    name: '볼트 테슬라',
    classTitle: '특수 고전압 아크 전차',
    concept: '구리 권선 테슬라 코일과 3지 아크 방전 포탑으로 근접 유도 전격과 EMP 봉인, 악천후 낙뢰를 다루는 전차',
    stats: { firepower: 85, destruction: 62, health: 72, precision: 86 },
    maxHp: 265,
    primaryColor: '#374457',
    secondaryColor: '#1e2633',
    accentColor: '#f59e0b',
    camoPattern: 'tesla_gunmetal',
    weapons: [
      {
        id: 'tesla_w1',
        slot: 1,
        slotLabel: '무제한',
        name: '아크 번개탄',
        shortTag: '근접 전기 체인 유도',
        description: '적 전차 반경 7m 이내로 접근하면 실시간 아크 방전이 연결되며 적 방향으로 탄도가 휘어집니다.',
        maxAmmo: -1,
        damage: 46,
        blastRadius: 4.1,
        craterDepth: 0.9,
        knockback: 2.2,
        windFactor: 0.9,
        speedScale: 1.03,
        color: '#38bdf8',
        warheadVisual: 'tesla_orb',
        behavior: 'arc_homing',
      },
      {
        id: 'tesla_w2',
        slot: 2,
        slotLabel: '특수 · 3발',
        name: 'EMP 교란탄',
        shortTag: '특수무기 1턴 봉인',
        description: '고출력 전자기 펄스 돔을 터뜨려 피격된 상대의 특수·필살 무기(2·3번 슬롯)를 1턴간 봉인합니다.',
        maxAmmo: 3,
        damage: 35,
        blastRadius: 6.1,
        craterDepth: 0.7,
        knockback: 1.6,
        windFactor: 0.95,
        speedScale: 1.02,
        color: '#f59e0b',
        warheadVisual: 'tesla_orb',
        behavior: 'emp_seal',
      },
      {
        id: 'tesla_w3',
        slot: 3,
        slotLabel: '필살 · 2발',
        name: '벼락 유도탄',
        shortTag: '폭우·눈보라 1.3배',
        actionLabel: '즉시 낙뢰 강타',
        description: '상공에서 다중 분기 낙뢰를 내리꽂습니다. 폭우·눈보라 날씨에는 대기 전하 시너지로 화력이 1.3배 증폭됩니다.',
        maxAmmo: 2,
        damage: 65,
        blastRadius: 5.5,
        craterDepth: 1.25,
        knockback: 3.8,
        windFactor: 0.9,
        speedScale: 1.04,
        color: '#fde047',
        warheadVisual: 'tesla_orb',
        behavior: 'thunder_synergy',
      },
    ],
  },
  {
    id: 'goliath_siege',
    index: 7,
    code: 'SPG-07',
    name: '골리앗 시즈',
    classTitle: '초중량 대구경 자주곡사포',
    concept: '240mm 초구경 공성 곡사포와 후방 유압식 주퇴 스페이드, 탄약 장전 크레인을 탑재한 중포병 화력 끝판왕',
    stats: { firepower: 96, destruction: 90, health: 86, precision: 68 },
    maxHp: 295,
    primaryColor: '#6b634b',
    secondaryColor: '#3a3629',
    accentColor: '#f97316',
    camoPattern: 'siege_khaki',
    weapons: [
      {
        id: 'goliath_w1',
        slot: 1,
        slotLabel: '무제한',
        name: '중력 도약탄',
        shortTag: '착탄 후 도약 2차폭발',
        description: '1차 착탄 폭발로 지면을 파낸 직후 탄두가 전방으로 한 번 더 도약(Hop)해 연속 2차 폭발을 일으킵니다.',
        maxAmmo: -1,
        damage: 34,
        blastRadius: 4.3,
        craterDepth: 1.1,
        knockback: 2.6,
        windFactor: 1.05,
        speedScale: 0.98,
        color: '#fb923c',
        warheadVisual: 'heavy_siege',
        behavior: 'siege_hop',
      },
      {
        id: 'goliath_w2',
        slot: 2,
        slotLabel: '특수 · 3발',
        name: '집속 융단폭탄',
        shortTag: '수평 6연속 자탄 투하',
        actionLabel: '융단폭격 투하 개시',
        description: '정점(또는 액션 발동 시)부터 모탄이 전방을 가로지르며 아래로 6발의 고폭 자탄을 일렬 융단 투하합니다.',
        maxAmmo: 3,
        damage: 20,
        blastRadius: 3.4,
        craterDepth: 0.95,
        knockback: 1.8,
        windFactor: 1.0,
        speedScale: 1.02,
        color: '#f59e0b',
        warheadVisual: 'heavy_siege',
        behavior: 'carpet_cluster_6',
      },
      {
        id: 'goliath_w3',
        slot: 3,
        slotLabel: '필살 · 1발',
        name: '벙커버스터 핵구탄',
        shortTag: '지층 관통 버섯구름',
        description: '지표면을 뚫고 암반 깊숙이 관통한 뒤 지연 기폭하여 거대한 화염 버섯구름과 대분화구를 생성합니다.',
        maxAmmo: 1,
        damage: 88,
        blastRadius: 8.8,
        craterDepth: 2.0,
        knockback: 6.5,
        windFactor: 1.08,
        speedScale: 0.95,
        color: '#ef4444',
        warheadVisual: 'heavy_siege',
        behavior: 'bunker_buster',
      },
    ],
  },
  {
    id: 'valkyrie_hover',
    index: 8,
    code: 'HVR-08',
    name: '발키리 호버',
    classTitle: '전술 중력자 호버 강습전차',
    concept: '4기 리프트 터빈 팬과 에어로 벡터 윙, 그라비톤 트윈 캐논으로 급강하 유도와 중력장 공습을 펼치는 호버 전차',
    stats: { firepower: 86, destruction: 74, health: 76, precision: 94 },
    maxHp: 255,
    primaryColor: '#334155',
    secondaryColor: '#0f172a',
    accentColor: '#10b981',
    camoPattern: 'valkyrie_aero',
    weapons: [
      {
        id: 'valkyrie_w1',
        slot: 1,
        slotLabel: '무제한',
        name: '레이저 유도탄',
        shortTag: '공중 락온 급강하',
        actionLabel: '레이저 락온 급강하',
        description: '정점 통과 후(또는 액션 발동 즉시) 적 전차를 레이저 조준선으로 락온하여 초고속 직선 급강하 타격합니다.',
        maxAmmo: -1,
        damage: 47,
        blastRadius: 3.9,
        craterDepth: 0.9,
        knockback: 2.4,
        windFactor: 0.55,
        speedScale: 1.04,
        color: '#10b981',
        warheadVisual: 'guided_fin',
        behavior: 'laser_dive',
      },
      {
        id: 'valkyrie_w2',
        slot: 2,
        slotLabel: '특수 · 3발',
        name: '블랙홀 인력탄',
        shortTag: '중력 흡인 + 붕괴폭발',
        description: '착탄 지점에 중력 특이점을 열어 주변 적 전차를 중심·절벽 쪽으로 강하게 끌어당긴 뒤 붕괴 폭발합니다.',
        maxAmmo: 3,
        damage: 48,
        blastRadius: 7.4,
        craterDepth: 1.2,
        knockback: -9.5,
        windFactor: 0.7,
        speedScale: 1.02,
        color: '#34d399',
        warheadVisual: 'graviton_core',
        behavior: 'blackhole_pull',
      },
      {
        id: 'valkyrie_w3',
        slot: 3,
        slotLabel: '필살 · 1발',
        name: '발키리 편대 공습',
        shortTag: '스텔스기 횡단 4연폭격',
        actionLabel: '발키리 공습 호출',
        description: '신호탄 좌표 상공으로 발키리 스텔스 전술기가 고속 횡단 비행하며 목표 일대에 4연속 정밀 폭격을 퍼붓습니다.',
        maxAmmo: 1,
        damage: 28,
        blastRadius: 4.3,
        craterDepth: 1.05,
        knockback: 3.0,
        windFactor: 0.65,
        speedScale: 1.04,
        color: '#6ee7b7',
        warheadVisual: 'guided_fin',
        behavior: 'valkyrie_airstrike',
      },
    ],
  },
];

export function getTankSpecById(id: TankId): TankSpec {
  return TANK_SPECS.find((t) => t.id === id) ?? TANK_SPECS[0];
}

export function getTerrainConceptById(id: TerrainConceptId): TerrainConceptSpec {
  return TERRAIN_CONCEPTS.find((c) => c.id === id) ?? TERRAIN_CONCEPTS[0];
}
