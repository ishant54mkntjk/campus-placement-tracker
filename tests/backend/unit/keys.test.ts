import { describe, expect, it } from 'vitest';
import {
  applicantGuardKeys,
  applicationGsiKeys,
  applicationKeys,
  auditActorGsi1Keys,
  auditInstitutionGsi2Keys,
  auditKeys,
  driveAssignmentGsi2Keys,
  driveAssignmentKeys,
  driveGsiKeys,
  driveKeys,
  emailLockKeys,
  idempotencyKeys,
  institutionKeys,
  interviewKeys,
  normalizeEmail,
  normalizeSearchText,
  notificationFeedKeys,
  notificationPartitionKey,
  notificationUnreadKeys,
  offerGsi1Keys,
  offerKeys,
  rateLimitKeys,
  statsAppsKeys,
  statsDailyKeys,
  statsDrivesKeys,
  userGsiKeys,
  userKeys,
  wsConnectionGsi1Keys,
  wsConnectionKeys,
} from '../../../backend/src/repositories/keys.js';
import { ValidationError } from '../../../backend/src/shared/errors/app-error.js';

describe('DynamoDB single-table key builders', () => {
  it('builds deterministic base and GSI keys for users, institutions, and email locks', () => {
    expect(institutionKeys('inst_mit')).toEqual({
      PK: 'INST#inst_mit',
      SK: 'METADATA',
    });
    expect(emailLockKeys('  Asha@Campus.EDU ')).toEqual({
      PK: 'EMAIL#asha@campus.edu',
      SK: 'LOCK',
    });
    expect(userKeys('usr_01')).toEqual({
      PK: 'USER#usr_01',
      SK: 'PROFILE',
    });
    expect(
      userGsiKeys({
        institutionId: 'inst_mit',
        userId: 'usr_01',
        fullName: '  Asha   Sharma ',
        role: 'STUDENT',
        accountStatus: 'ACTIVE',
      }),
    ).toEqual({
      GSI1PK: 'INST#inst_mit#USERS#NAME',
      GSI1SK: 'NAME#asha sharma#USER#usr_01',
      GSI2PK: 'INST#inst_mit#USERS',
      GSI2SK: 'ROLE#STUDENT#STATUS#ACTIVE#USER#usr_01',
    });
  });

  it('builds deterministic keys for drives, assignments, applications, interviews, and offers', () => {
    expect(driveKeys('inst_mit', 'drv_101')).toEqual({
      PK: 'INST#inst_mit#DRIVE#drv_101',
      SK: 'METADATA',
    });
    expect(
      driveGsiKeys({
        institutionId: 'inst_mit',
        driveId: 'drv_101',
        status: 'OPEN',
        driveDateIso: '2026-12-20T09:00:00.000Z',
        companyName: 'Acme Cloud',
      }),
    ).toEqual({
      GSI1PK: 'INST#inst_mit#DRIVES',
      GSI1SK: 'STATUS#OPEN#DATE#2026-12-20T09:00:00.000Z#DRIVE#drv_101',
      GSI2PK: 'INST#inst_mit#DRIVES#COMPANY',
      GSI2SK: 'COMPANY#acme cloud#DRIVE#drv_101',
    });
    expect(driveAssignmentKeys('inst_mit', 'drv_101', 'usr_rec_09')).toEqual({
      PK: 'INST#inst_mit#DRIVE#drv_101',
      SK: 'RECRUITER#usr_rec_09',
    });
    expect(
      driveAssignmentGsi2Keys({
        institutionId: 'inst_mit',
        driveId: 'drv_101',
        recruiterId: 'usr_rec_09',
        driveDateIso: '2026-12-20T09:00:00.000Z',
      }),
    ).toEqual({
      GSI2PK: 'INST#inst_mit#RECRUITER#usr_rec_09#DRIVES',
      GSI2SK: 'DATE#2026-12-20T09:00:00.000Z#DRIVE#drv_101',
    });

    expect(applicationKeys('inst_mit', 'app_501')).toEqual({
      PK: 'INST#inst_mit#APP#app_501',
      SK: 'METADATA',
    });
    expect(applicantGuardKeys('inst_mit', 'drv_101', 'usr_01')).toEqual({
      PK: 'INST#inst_mit#DRIVE#drv_101',
      SK: 'APPLICANT#usr_01',
    });
    expect(
      applicationGsiKeys({
        institutionId: 'inst_mit',
        applicationId: 'app_501',
        driveId: 'drv_101',
        studentId: 'usr_01',
        status: 'SHORTLISTED',
        createdAtIso: '2026-12-08T10:00:00.000Z',
      }),
    ).toEqual({
      GSI1PK: 'INST#inst_mit#STUDENT#usr_01#APPS',
      GSI1SK: 'STATUS#SHORTLISTED#CREATED#2026-12-08T10:00:00.000Z#APP#app_501',
      GSI2PK: 'INST#inst_mit#DRIVE#drv_101#APPS',
      GSI2SK: 'STATUS#SHORTLISTED#CREATED#2026-12-08T10:00:00.000Z#APP#app_501',
    });

    expect(interviewKeys('inst_mit', 'app_501', 2, 'int_701')).toEqual({
      PK: 'INST#inst_mit#APP#app_501',
      SK: 'INTERVIEW#002#int_701',
    });
    expect(offerKeys('inst_mit', 'app_501')).toEqual({
      PK: 'INST#inst_mit#APP#app_501',
      SK: 'OFFER',
    });
    expect(
      offerGsi1Keys({
        institutionId: 'inst_mit',
        studentId: 'usr_01',
        issuedAtIso: '2026-12-25T12:00:00.000Z',
        offerId: 'off_901',
      }),
    ).toEqual({
      GSI1PK: 'INST#inst_mit#STUDENT#usr_01#OFFERS',
      GSI1SK: 'ISSUED#2026-12-25T12:00:00.000Z#OFFER#off_901',
    });
  });

  it('builds keys for notifications, unread index, audit (incl. sharding), WS, TTL, and dashboard stats', () => {
    expect(notificationPartitionKey('inst_mit', 'usr_01')).toBe(
      'INST#inst_mit#USER#usr_01#NOTIFS',
    );
    expect(
      notificationFeedKeys(
        'inst_mit',
        'usr_01',
        '2026-12-25T12:00:05.000Z',
        'ntf_01',
      ),
    ).toEqual({
      PK: 'INST#inst_mit#USER#usr_01#NOTIFS',
      SK: 'TIME#2026-12-25T12:00:05.000Z#NOTIF#ntf_01',
    });
    expect(
      notificationUnreadKeys(
        'inst_mit',
        'usr_01',
        '2026-12-25T12:00:05.000Z',
        'ntf_01',
      ),
    ).toEqual({
      PK: 'INST#inst_mit#USER#usr_01#NOTIFS',
      SK: 'UNREAD#2026-12-25T12:00:05.000Z#NOTIF#ntf_01',
    });

    expect(
      auditKeys(
        'inst_mit',
        'OFFER',
        'off_901',
        '2026-12-25T12:00:00.000Z',
        'aud_01',
      ),
    ).toEqual({
      PK: 'INST#inst_mit#AUDIT#OFFER#off_901',
      SK: 'TIME#2026-12-25T12:00:00.000Z#AUDIT#aud_01',
    });
    expect(
      auditActorGsi1Keys(
        'inst_mit',
        'usr_tpo_01',
        '2026-12-25T12:00:00.000Z',
        'aud_01',
      ),
    ).toEqual({
      GSI1PK: 'INST#inst_mit#ACTOR#usr_tpo_01#AUDIT',
      GSI1SK: 'TIME#2026-12-25T12:00:00.000Z#AUDIT#aud_01',
    });
    expect(
      auditInstitutionGsi2Keys(
        'inst_mit',
        '2026-12-25T12:00:00.000Z',
        'aud_01',
      ),
    ).toEqual({
      GSI2PK: 'INST#inst_mit#AUDIT',
      GSI2SK: 'TIME#2026-12-25T12:00:00.000Z#AUDIT#aud_01',
    });
    expect(
      auditInstitutionGsi2Keys(
        'inst_mit',
        '2026-12-25T12:00:00.000Z',
        'aud_01',
        3,
      ),
    ).toEqual({
      GSI2PK: 'INST#inst_mit#AUDIT#S#3',
      GSI2SK: 'TIME#2026-12-25T12:00:00.000Z#AUDIT#aud_01',
    });

    expect(wsConnectionKeys('conn_xyz')).toEqual({
      PK: 'WSCONN#conn_xyz',
      SK: 'METADATA',
    });
    expect(wsConnectionGsi1Keys('inst_mit', 'usr_01', 'conn_xyz')).toEqual({
      GSI1PK: 'INST#inst_mit#USER#usr_01#WSCONNS',
      GSI1SK: 'CONN#conn_xyz',
    });
    expect(rateLimitKeys('OTP_SEND', 'asha@campus.edu', 29943360)).toEqual({
      PK: 'RATELIMIT#OTP_SEND#asha@campus.edu',
      SK: 'WINDOW#29943360',
    });
    expect(idempotencyKeys('APPLY', 'usr_01', 'idem_8f1c')).toEqual({
      PK: 'IDEMP#APPLY#usr_01#idem_8f1c',
      SK: 'RECORD',
    });
    expect(statsDrivesKeys('inst_mit')).toEqual({
      PK: 'INST#inst_mit#STATS',
      SK: 'DRIVES',
    });
    expect(statsAppsKeys('inst_mit')).toEqual({
      PK: 'INST#inst_mit#STATS',
      SK: 'APPS',
    });
    expect(statsDailyKeys('inst_mit', '2026-12-08')).toEqual({
      PK: 'INST#inst_mit#STATS#DAILY',
      SK: 'DAY#2026-12-08',
    });
  });

  it('rejects delimiter injection (#) and empty key parts', () => {
    expect(() => institutionKeys('inst#other')).toThrow(ValidationError);
    expect(() => userKeys('')).toThrow(ValidationError);
    expect(() => statsDailyKeys('inst_mit', '2026/12/08')).toThrow(
      ValidationError,
    );
    expect(normalizeEmail(' Test.User@Campus.EDU ')).toBe(
      'test.user@campus.edu',
    );
    expect(normalizeSearchText('  Acme   Cloud  ')).toBe('acme cloud');
  });
});
