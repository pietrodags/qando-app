import { NgOptimizedImage } from '@angular/common';
import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { AccountCorner } from './account-corner';

@Component({
  selector: 'app-header',
  imports: [AccountCorner, NgOptimizedImage, RouterLink, TranslocoPipe],
  styleUrl: './app-header.scss',
  templateUrl: './app-header.html',
})
export class AppHeader {}
