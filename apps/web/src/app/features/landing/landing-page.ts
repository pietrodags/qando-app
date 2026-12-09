import { Location, NgOptimizedImage } from '@angular/common';
import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { AccountCorner } from '../../core/layout/account-corner';
import { WavesBackground } from '../../core/layout/waves-background/waves-background';
import { BrandText } from './brand-text';
import { ConnectBlock } from './connect-block';
import { NowPill } from './now-pill';

/** Brings its own header and background: its route says `ownFrame`. */
@Component({
  selector: 'app-landing-page',
  imports: [
    AccountCorner,
    BrandText,
    ConnectBlock,
    NgOptimizedImage,
    NowPill,
    RouterLink,
    TranslocoPipe,
    WavesBackground,
  ],
  styleUrl: './landing-page.scss',
  templateUrl: './landing-page.html',
})
export class LandingPage {
  /** With the page's own address: the document's base is the root, so a bare `#ia` would leave it. */
  protected readonly toConnect = `${inject(Location).path()}#ia`;
}
