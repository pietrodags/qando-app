import { Location, NgOptimizedImage } from '@angular/common';
import { Component, inject, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { AccountCorner } from '../../core/layout/account-corner';
import { BrandText } from './brand-text';
import { ClearCorners } from './clear-corners';
import { ConnectBlock } from './connect-block';
import { Entrance, Enters } from './entrance';
import { LandingWaves } from './landing-waves';
import { Letters } from './letters';
import { NowPill } from './now-pill';
import { Tour } from './tour';

/** Brings its own header and background: its route says `ownFrame`. */
@Component({
  selector: 'app-landing-page',
  imports: [
    AccountCorner,
    BrandText,
    ClearCorners,
    ConnectBlock,
    Entrance,
    Enters,
    LandingWaves,
    Letters,
    NgOptimizedImage,
    NowPill,
    RouterLink,
    Tour,
    TranslocoPipe,
  ],
  styleUrl: './landing-page.scss',
  templateUrl: './landing-page.html',
  hostDirectives: [Entrance],
})
export class LandingPage {
  private readonly tour = viewChild.required(Tour);
  private readonly path = inject(Location).path();

  /** With the page's address: the document's base is the root, so a bare `#ia` would leave it. */
  protected readonly toTour = `${this.path}#como-funciona`;
  protected readonly toConnect = `${this.path}#ia`;

  protected startTour(press: MouseEvent): void {
    if (press.ctrlKey || press.metaKey || press.shiftKey || press.altKey) return;
    press.preventDefault();
    this.tour().start();
  }
}
