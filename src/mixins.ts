import { proxyMix, softMixProtos } from './proxy';
import { Class, CtorArgsOf, InstanceTypeOf, StaticTypeOf } from './types'; // TODO: need something more than just Longest: also forces all to be subset of longest
import { settings } from './settings';
import { copyProps, hardMixProtos } from './util';
import { directDecoratorSearch, deepDecoratorSearch, PropertyAndMethodDecorators } from './decorator';
import { registerMixins } from './mixin-tracking';

type Mixin<T extends Class[]> =
	Class<
		CtorArgsOf<T>,
		InstanceTypeOf<T>,
		StaticTypeOf<T>
	>;

function Mixin<T extends Class[]>(...constructors: T): Mixin<T> {
	const prototypes = constructors.map(constructor => constructor.prototype);

	// Here we gather up the init functions of the ingredient prototypes, combine them into one init function, and
	// attach it to the mixed class prototype.  The reason we do this is because we want the init functions to mix
	// similarly to constructors -- not methods, which simply override each other.
	const initFunctionName = settings.initFunction;
	if (initFunctionName !== null) {
		const initFunctions: Function[] = prototypes
			.map(proto => proto[initFunctionName])
			.filter(func => typeof func === 'function');

		const combinedInitFunction = function (...args) {
			for (let initFunction of initFunctions)
				initFunction.apply(this, args);
		};

		const extraProto = { [initFunctionName]: combinedInitFunction };

		prototypes.push(extraProto);
	}

	function MixedClass(...args) {
		for (const constructor of constructors)
			// @ts-ignore: potentially abstract class
			copyProps(this, new constructor(...args));

		if (initFunctionName !== null && typeof this[initFunctionName] === 'function')
			this[initFunctionName].apply(this, args);
	}

	MixedClass.prototype = settings.prototypeStrategy === 'copy'
		? hardMixProtos(prototypes, MixedClass)
		: softMixProtos(prototypes, MixedClass);

	Object.setPrototypeOf(
		MixedClass,
		settings.staticsStrategy === 'copy'
			? hardMixProtos(constructors, null, ['prototype'])
			: proxyMix(constructors, Function.prototype)
	);

	let DecoratedMixedClass: any = MixedClass;

	if (settings.decoratorInheritance !== 'none') {
		const classDecorators = settings.decoratorInheritance === 'deep'
			? deepDecoratorSearch(...constructors)
			: directDecoratorSearch(...constructors);

		for (let decorator of classDecorators?.class ?? []) {
			const result = decorator(DecoratedMixedClass);

			if (result) {
				DecoratedMixedClass = result;
			}
		}

		applyPropAndMethodDecorators(classDecorators?.static ?? {}, DecoratedMixedClass);
		applyPropAndMethodDecorators(classDecorators?.instance ?? {}, DecoratedMixedClass.prototype);
	}

	registerMixins(DecoratedMixedClass, constructors);

	return DecoratedMixedClass;
}

const applyPropAndMethodDecorators = (propAndMethodDecorators: PropertyAndMethodDecorators, target: Object) => {
	const propDecorators = propAndMethodDecorators.property;
	const methodDecorators = propAndMethodDecorators.method;

	if (propDecorators)
		for (let key in propDecorators)
			for (let decorator of propDecorators[key])
				decorator(target, key);

	if (methodDecorators)
		for (let key in methodDecorators)
			for (let decorator of methodDecorators[key])
				decorator(target, key, Object.getOwnPropertyDescriptor(target, key)!);
};

/**
 * A decorator version of the `Mixin` function.  You'll want to use this instead of `Mixin` for mixing generic classes.
 */
const mix = <T extends Class[]>(...ingredients: T) =>
	<C extends Class>(decoratedClass: C) => {
		const mixedClass = Mixin(...ingredients, decoratedClass);

		Object.defineProperty(mixedClass, 'name', {
			value: decoratedClass.name,
			writable: false,
		});

		return mixedClass;
	};

export { Mixin, mix };
