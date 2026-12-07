import * as ts from 'typescript';

interface ComponentImportBindings {
    names: Set<string>;
    namespaces: Set<string>;
}

const bindingsCache = new WeakMap<ts.SourceFile, ComponentImportBindings>();

/**
 * The local names under which a source file imports Angular's `Component` decorator: named
 * imports, including aliases (`import { Component as NgComponent } from '@angular/core'`), and
 * namespace imports (`import * as ng from '@angular/core'`, used as `@ng.Component`).
 */
function getComponentImportBindings(sourceFile: ts.SourceFile): ComponentImportBindings {
    const cached = bindingsCache.get(sourceFile);
    if (cached) {
        return cached;
    }
    const bindings: ComponentImportBindings = { names: new Set(), namespaces: new Set() };
    for (const statement of sourceFile.statements) {
        if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || statement.moduleSpecifier.text !== '@angular/core') {
            continue;
        }
        const namedBindings = statement.importClause?.namedBindings;
        if (!namedBindings) {
            continue;
        }
        if (ts.isNamespaceImport(namedBindings)) {
            bindings.namespaces.add(namedBindings.name.text);
            continue;
        }
        for (const element of namedBindings.elements) {
            if ((element.propertyName ?? element.name).text === 'Component') {
                bindings.names.add(element.name.text);
            }
        }
    }
    bindingsCache.set(sourceFile, bindings);
    return bindings;
}

/**
 * True when `expression` (the callee of a decorator call) refers to Angular's `Component`: the
 * plain `Component` identifier, a local alias of it imported from `@angular/core`, or `Component`
 * accessed on a namespace import of `@angular/core`.
 */
export function isComponentDecoratorExpression(expression: ts.LeftHandSideExpression): boolean {
    const bindings = getComponentImportBindings(expression.getSourceFile());
    if (ts.isIdentifier(expression)) {
        return expression.text === 'Component' || bindings.names.has(expression.text);
    }
    return ts.isPropertyAccessExpression(expression) && ts.isIdentifier(expression.expression) && expression.name.text === 'Component' && bindings.namespaces.has(expression.expression.text);
}

/**
 * The string literal that holds a component's inline template, given the initializer of its `template`
 * property: the initializer itself when it is a string literal, or the initializer of the top-level
 * `const` of the same file that it names (`const TEMPLATE = \`...\`; @Component({ template: TEMPLATE })`).
 * Undefined when the template is built in any other way (a concatenation, a template with
 * substitutions, an imported constant, a call), which a migration cannot rewrite and should report.
 */
export function resolveTemplateLiteral(initializer: ts.Expression): ts.StringLiteralLike | undefined {
    if (ts.isStringLiteralLike(initializer)) {
        return initializer;
    }
    if (!ts.isIdentifier(initializer)) {
        return undefined;
    }
    for (const statement of initializer.getSourceFile().statements) {
        if (!ts.isVariableStatement(statement) || !(statement.declarationList.flags & ts.NodeFlags.Const)) {
            continue;
        }
        for (const declaration of statement.declarationList.declarations) {
            if (ts.isIdentifier(declaration.name) && declaration.name.text === initializer.text) {
                return declaration.initializer && ts.isStringLiteralLike(declaration.initializer) ? declaration.initializer : undefined;
            }
        }
    }
    return undefined;
}
