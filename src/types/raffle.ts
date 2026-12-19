export interface RaffleGroup {
  id: string;
  name: string;
}

export interface Participant {
  id: string;
  name: string;
  detail?: string;
  groupId: string;
  ticketNumber: string;
  source: 'manual' | 'csv';
  addedAt: number;
}

export interface WinnerRecord {
  id: string;
  participantId: string;
  name: string;
  detail?: string;
  groupName: string;
  ticketNumber: string;
  prize: string;
  drawnAt: number;
}

export type DrawPhase = 'IDLE' | 'COUNTDOWN' | 'REVEALED';

export interface RaffleSettings {
  excludePastWinners: boolean;
  soundEnabled: boolean;
  prizeTitle: string;
  selectedDrawGroupId: string; // 'ALL' | 'DUAL' | RaffleGroup.id
  dualGroupIds: [string, string];
}
