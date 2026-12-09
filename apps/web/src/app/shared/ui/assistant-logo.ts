import { Component, input } from '@angular/core';

export type Assistant = 'claude' | 'claude-code' | 'chatgpt';

/** Drawn at the size of the text beside it (`--q-assistant-logo-size`). */
@Component({
  selector: 'app-assistant-logo',
  styleUrl: './assistant-logo.scss',
  templateUrl: './assistant-logo.html',
})
export class AssistantLogo {
  readonly assistant = input.required<Assistant>();
}
