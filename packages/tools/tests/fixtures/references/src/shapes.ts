export class Square {
  area(): number {
    return 4;
  }
}

export class Circle {
  area(): number {
    return 3;
  }
}

export const sizes = (): Array<number> => [
  new Square().area(),
  new Circle().area(),
];
