const games = Object.freeze({
  cursemark: 'Cursemark',
  necrovale: 'Necrovale',
  pathprodigy: 'Path of the Prodigy',
});

export const marketingProjects = Object.keys(games);
export const marketingProjectName = project => games[project] || 'Selected game';
export const supportsMarketing = project => Object.hasOwn(games, String(project).toLowerCase());

export function marketingBase(project) {
  const id = String(project).toLowerCase();
  if (!supportsMarketing(id)) throw new Error('Marketing is unavailable for this project.');
  return '/marketing/' + id;
}
