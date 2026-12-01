// Parse the registry object instead of assuming every panel uses dynamic().
export function registeredPanelIds(source, parse) {
  if (typeof parse !== 'function') throw new Error('Panel registry check requires a syntax parser');
  const ast = parse(source, { sourceType: 'module', plugins: ['jsx'] });
  for (const statement of ast.program.body) {
    const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
    if (declaration?.type !== 'VariableDeclaration') continue;
    const registry = declaration.declarations.find(d => d.id.name === 'PANEL_REGISTRY');
    if (!registry) continue;
    if (registry.init?.type !== 'ObjectExpression') throw new Error('PANEL_REGISTRY must be an explicit object');
    return registry.init.properties.map(p => {
      if (p.type !== 'ObjectProperty' || p.computed) throw new Error('Registry has an unresolved spread/computed entry');
      if (p.key.type === 'Identifier') return p.key.name;
      if (p.key.type === 'StringLiteral') return p.key.value;
      throw new Error('Registry has an unsupported key');
    });
  }
  throw new Error('PANEL_REGISTRY declaration missing');
}
