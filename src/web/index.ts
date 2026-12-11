import { initFilterPanel } from './filter-panel.js';
import { allResorts, hasLocation, map, onSelect, setFilter, start } from './main.js';
import { initResortView } from './resort-view.js';

document.querySelector('.grip')?.addEventListener('click', () => document.getElementById('panel')!.classList.toggle('expanded'));

void start().then(() => {
  initFilterPanel({ all: allResorts, hasLocation, setFilter });
  initResortView({ map, all: allResorts, onSelect });
});
