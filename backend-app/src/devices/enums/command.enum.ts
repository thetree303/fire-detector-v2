export enum CommandType {
  PUMP_ON = 'PUMP_ON',
  PUMP_OFF = 'PUMP_OFF',
  SILENCE_ALARM = 'SILENCE_ALARM',
}

export enum CommandStatus {
  PENDING = 'PENDING',
  EXECUTED = 'EXECUTED',
  REJECTED = 'REJECTED',
  TIMEOUT = 'TIMEOUT',
}
