import { changeNameEndpoint } from './auth/account-name.js';
import { deleteAccountEndpoint, sendDeletionCodeEndpoint } from './auth/account-deletion.js';
import {
  connectedApplicationsEndpoint,
  disconnectApplicationEndpoint,
} from './auth/connected-applications.js';
import { connectingApplicationEndpoint } from './auth/connecting-application.js';
import { googleSignInEndpoint } from './auth/google-sign-in.js';
import { sendSignInCodeEndpoint, signInEndpoint } from './auth/sign-in.js';
import { sessionEndpoint } from './auth/session.js';
import { signOutEndpoint } from './auth/sign-out.js';
import { dateInterpretationEndpoint } from './date-interpretations/date-interpretation.js';
import type { Endpoint } from './endpoint.js';
import { healthEndpoint } from './health/health.js';
import { cancelEventEndpoint } from './management/cancel-event.js';
import { changeDeadlineEndpoint, closeVotingEndpoint } from './management/change-deadline.js';
import { confirmOptionEndpoint } from './management/confirm-option.js';
import { createEventEndpoint } from './management/create-event.js';
import { managedEventEndpoint } from './management/managed-event.js';
import { myEventsEndpoint } from './management/my-events.js';
import { organizerVoteEndpoint } from './management/organizer-vote.js';
import { replaceOptionsEndpoint } from './management/replace-options.js';
import { retryEmailEndpoint } from './management/retry-email.js';
import {
  changeVotersEndpoint,
  chooseVotersEndpoint,
  markLinkSentEndpoint,
} from './management/voters.js';
import { castVoteEndpoint } from './public-events/cast-vote.js';
import { editVoteEndpoint, myVoteEndpoint } from './public-events/my-vote.js';
import { publicEventEndpoint } from './public-events/public-event.js';
import {
  accountVoteEndpoint,
  confirmEmailEndpoint,
  sendVoterCodeEndpoint,
} from './public-events/voter-email.js';
import { resultsEndpoint } from './results/results.js';
import {
  deleteVoterListEndpoint,
  saveVoterListEndpoint,
  voterListsEndpoint,
} from './voter-lists/voter-lists.js';

/**
 * The endpoints the OpenAPI document lists, each one served by the API. The authorization server,
 * the return from Google, the connector and the document's own pages serve routes of their own,
 * left out of it.
 */
export const endpoints: readonly Endpoint[] = [
  healthEndpoint,
  publicEventEndpoint,
  castVoteEndpoint,
  myVoteEndpoint,
  editVoteEndpoint,
  sendVoterCodeEndpoint,
  confirmEmailEndpoint,
  accountVoteEndpoint,
  resultsEndpoint,
  createEventEndpoint,
  managedEventEndpoint,
  confirmOptionEndpoint,
  replaceOptionsEndpoint,
  organizerVoteEndpoint,
  chooseVotersEndpoint,
  changeVotersEndpoint,
  markLinkSentEndpoint,
  cancelEventEndpoint,
  changeDeadlineEndpoint,
  closeVotingEndpoint,
  retryEmailEndpoint,
  myEventsEndpoint,
  sendSignInCodeEndpoint,
  signInEndpoint,
  googleSignInEndpoint,
  signOutEndpoint,
  sessionEndpoint,
  changeNameEndpoint,
  sendDeletionCodeEndpoint,
  deleteAccountEndpoint,
  connectingApplicationEndpoint,
  connectedApplicationsEndpoint,
  disconnectApplicationEndpoint,
  voterListsEndpoint,
  saveVoterListEndpoint,
  deleteVoterListEndpoint,
  dateInterpretationEndpoint,
];
